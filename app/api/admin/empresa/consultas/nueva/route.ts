import { NextResponse } from 'next/server';
import { z } from 'zod';
import { sanitizeText } from '@/lib/sanitize';
import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { unitCodeInProject } from '@/lib/analytics/project-unit';
import { buildEventRows, validateNote } from '@/lib/lead-events';
import { serverError } from '@/lib/api-errors';
import { readJsonObject, validateJson } from '@/lib/api-validate';

const blankToNull = (v: unknown) => (typeof v === 'string' ? v.trim() || null : v);
const cleanOrNull = (v: unknown) => (typeof v === 'string' ? sanitizeText(v) || null : v);

const schema = z.object({
  projectId: z.string().min(1).max(200),
  name: z.preprocess((v) => (typeof v === 'string' ? sanitizeText(v) : v), z.string().min(1, 'El nombre es obligatorio').max(200)),
  email: z.preprocess(blankToNull, z.email({ message: 'Email inválido' }).max(254).nullish()),
  phone: z.preprocess(cleanOrNull, z.string().max(40).nullish()),
  unitId: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.uuid({ message: 'Id inválido' }).nullish()),
  note: z.string().optional(),
});

// Alta manual de una consulta (administradores y gestores de la empresa): un
// proyecto de la empresa, nombre, y opcionalmente contacto, unidad y una nota
// que queda en el historial. 201 { id }.
export async function POST(request: Request) {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;
  const { user, company } = access.working;

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, schema);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;

  let noteBody: string | null = null;
  if (body.note !== undefined && body.note.trim() !== '' ) {
    const note = validateNote(body.note);
    if ('error' in note) return NextResponse.json({ error: note.error }, { status: 400 });
    noteBody = note.body;
  }

  try {
    const projects = await companyProjects(company.id);
    if (!projects.some((p) => p.id === body.projectId)) {
      return NextResponse.json({ error: 'Proyecto no encontrado.' }, { status: 404 });
    }

    let unit: { id: string; code: string } | null = null;
    if (body.unitId) {
      unit = await unitCodeInProject(body.unitId, body.projectId);
      if (!unit) return NextResponse.json({ error: 'La unidad no es de este proyecto.' }, { status: 400 });
    }

    // Service role, ya acotado al proyecto de la empresa de quien pide.
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('leads')
      .insert({
        project_id: body.projectId,
        name: body.name,
        email: body.email ?? null,
        phone: body.phone ?? null,
        unit_id: unit?.id ?? null,
        unit_name: unit?.code ?? null,
        source: 'manual',
        status: 'nuevo',
      })
      .select('id')
      .single();
    if (error) throw error;
    const id = data.id as string;

    if (noteBody) {
      const { error: eventError } = await admin
        .from('lead_events')
        .insert(buildEventRows([{ kind: 'nota', body: noteBody }], { leadId: id, projectId: body.projectId, userId: user.id }));
      // La consulta ya existe: si la nota no se pudo guardar se avisa en el log.
      if (eventError) console.error('[consultas/nueva] no se pudo escribir la nota', eventError);
    }
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) {
    return serverError(e, 'No se pudo crear la consulta.');
  }
}

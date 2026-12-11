import { NextResponse } from 'next/server';
import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';
import { loadVisitas } from '@/lib/company/visitas-data';
import { companyDataErrorResponse } from '@/lib/company/data-error';
import { z } from 'zod';
import { sanitizeMultiline, sanitizeText } from '@/lib/sanitize';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { buildEventRows } from '@/lib/lead-events';
import { validarTurno, TURNO_OCUPADO } from '@/lib/visit-schedule';
import { textoTurno } from '@/lib/whatsapp-bot/visitas';

// Agenda de visitas de todos los proyectos de la empresa (administradores y
// gestores). ?when=proximas|pasadas&project=<id>, o ?desde=&hasta= (calendario).
// La lógica está en loadVisitas, que también usa la página para llegar con los
// datos; esta ruta sirve los cambios de semana, vista y proyecto desde el cliente.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md
export async function GET(request: Request) {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;

  const params = new URL(request.url).searchParams;
  try {
    return NextResponse.json(await loadVisitas(access.working.company, {
      when: params.get('when'),
      desde: params.get('desde'),
      hasta: params.get('hasta'),
      project: params.get('project'),
    }));
  } catch (e) {
    return companyDataErrorResponse(e) ?? serverError(e, 'No se pudieron cargar las visitas.');
  }
}

const postSchema = z.object({
  projectId: z.string().min(1).max(200),
  leadId: z.uuid({ message: 'Id inválido' }).nullish(),
  name: z.preprocess((v) => (typeof v === 'string' ? sanitizeText(v, 120) : v), z.string().min(1, 'El nombre es obligatorio').max(120)),
  phone: z.preprocess((v) => (typeof v === 'string' ? sanitizeText(v, 40) || null : v), z.string().max(40).nullish()),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Hora inválida'),
  minutes: z.number().int().optional(),
  assignedTo: z.uuid({ message: 'Id inválido' }).nullish(),
  note: z.preprocess((v) => (typeof v === 'string' ? sanitizeMultiline(v, 2000) || null : v), z.string().max(2000).nullish()),
});

// Agendar una visita desde el panel (administradores y gestores de la empresa).
// Mismo criterio de turno ocupado que el bot: otra visita agendada/confirmada
// del proyecto que se pise (y el índice único como red de seguridad). 201 { id }.
export async function POST(request: Request) {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;
  const { user, company } = access.working;

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, postSchema);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;

  try {
    const projects = await companyProjects(company.id);
    if (!projects.some((p) => p.id === body.projectId)) {
      return NextResponse.json({ error: 'Proyecto no encontrado.' }, { status: 404 });
    }
    const turno = validarTurno(body.date, body.time, body.minutes ?? 30, new Date());
    if (!turno.ok) return NextResponse.json({ error: turno.error }, { status: 400 });

    // Service role, ya acotado a un proyecto de la empresa de quien pide.
    const admin = createAdminClient();

    if (body.leadId) {
      const { data, error } = await admin.from('leads').select('id').eq('id', body.leadId).eq('project_id', body.projectId).maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ error: 'La consulta no es de este proyecto.' }, { status: 400 });
    }

    // Quien acompaña: administrador o gestor de la empresa (igual que el responsable de una consulta).
    if (body.assignedTo) {
      const { data, error } = await admin
        .from('company_members').select('user_id')
        .eq('company_id', company.id).eq('user_id', body.assignedTo).in('role', ['administrador', 'gestor']).maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ error: 'Quien acompaña tiene que ser administrador o gestor de la empresa.' }, { status: 400 });
    }

    const busy = await admin
      .from('wa_visitas').select('id')
      .eq('project_id', body.projectId).in('estado', ['agendada', 'confirmada'])
      .lt('inicio', turno.end.toISOString()).gt('fin', turno.start.toISOString()).limit(1);
    if (busy.error) throw busy.error;
    if ((busy.data ?? []).length > 0) return NextResponse.json({ error: `${TURNO_OCUPADO} Elegí otro horario.` }, { status: 409 });

    const { data, error } = await admin
      .from('wa_visitas')
      .insert({
        project_id: body.projectId,
        lead_id: body.leadId ?? null,
        inicio: turno.start.toISOString(),
        fin: turno.end.toISOString(),
        nombre: body.name,
        telefono: body.phone ?? null,
        notas: body.note ?? null,
        assigned_to: body.assignedTo ?? null,
        estado: 'agendada',
      })
      .select('id')
      .single();
    if (error) {
      if ((error as { code?: string }).code === '23505') return NextResponse.json({ error: `${TURNO_OCUPADO} Elegí otro horario.` }, { status: 409 });
      throw error;
    }

    if (body.leadId) {
      const { error: eventError } = await admin
        .from('lead_events')
        .insert(buildEventRows([{ kind: 'visita', body: `Visita agendada: ${textoTurno(turno.start)}` }], { leadId: body.leadId, projectId: body.projectId, userId: user.id }));
      // La visita ya está agendada: un historial que no se pudo escribir se avisa en el log.
      if (eventError) console.error('[visitas POST] no se pudo escribir el historial', eventError);
    }
    return NextResponse.json({ id: data.id as string }, { status: 201 });
  } catch (e) {
    return serverError(e, 'No se pudo agendar la visita.');
  }
}

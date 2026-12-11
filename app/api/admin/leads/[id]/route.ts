import { NextResponse } from 'next/server';
import { resolveProjectIdFromLead, requireProjectAccess } from '@/lib/supabase/require-project-access';
import { createAdminClient } from '@/lib/supabase/admin';
import { unitCodeInProject } from '@/lib/analytics/project-unit';
import { diffLeadChanges, buildEventRows, type LeadSnapshot } from '@/lib/lead-events';
import { isValidEnum, LEAD_STATUSES } from '@/lib/validate';
import { serverError } from '@/lib/api-errors';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { leadPatchSchema } from '@/lib/content-schemas';

// Seguimiento de la consulta: etapa, responsable, próximo paso, contacto, unidad
// y descarte. Cada campo que cambia de verdad deja un evento en lead_events
// (service role, después de los chequeos de acá).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const projectId = await resolveProjectIdFromLead(id);
  if (!projectId) return NextResponse.json({ error: 'Lead no encontrado' }, { status: 404 });

  // Un editor ni llega acá: las políticas de leads le esconden la fila y resolveProjectIdFromLead da 404.
  const access = await requireProjectAccess(projectId, { revalidate: true, minRole: 'gestor' });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const { supabase, user } = access;

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  if (raw.data.status !== undefined && !isValidEnum(raw.data.status, LEAD_STATUSES)) {
    return NextResponse.json({ error: `status debe ser uno de: ${LEAD_STATUSES.join(', ')}` }, { status: 400 });
  }
  const parsed = validateJson(raw.data, leadPatchSchema);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;

  const { data: current, error: currentError } = await supabase.from('leads').select('*').eq('id', id).maybeSingle();
  if (currentError) return serverError(currentError);
  if (!current) return NextResponse.json({ error: 'Lead no encontrado' }, { status: 404 });

  try {
    const admin = createAdminClient();

    // El responsable: administrador o gestor de la empresa dueña del proyecto (un editor no lee las consultas).
    let assigneeLabel: string | null = null;
    if (typeof body.assignedTo === 'string' && body.assignedTo !== current.assigned_to) {
      const { data: project, error } = await admin.from('projects').select('company_id').eq('id', projectId).maybeSingle();
      if (error) throw error;
      const companyId = (project?.company_id as string | null) ?? null;
      let member: unknown = null;
      if (companyId) {
        const res = await admin.from('company_members').select('user_id').eq('company_id', companyId).eq('user_id', body.assignedTo).in('role', ['administrador', 'gestor']).maybeSingle();
        if (res.error) throw res.error;
        member = res.data;
      }
      if (!member) return NextResponse.json({ error: 'El responsable tiene que ser administrador o gestor de la empresa.' }, { status: 400 });
      const { data: profile } = await admin.from('profiles').select('display_name, handle').eq('id', body.assignedTo).maybeSingle();
      assigneeLabel = (profile?.display_name as string) || (profile?.handle as string) || null;
    }

    // La unidad tiene que ser de este proyecto.
    let unitName: string | null = null;
    if (typeof body.unitId === 'string' && body.unitId !== current.unit_id) {
      const unit = await unitCodeInProject(body.unitId, projectId);
      if (!unit) return NextResponse.json({ error: 'La unidad no es de este proyecto.' }, { status: 400 });
      unitName = unit.code;
    }

    const { updates, events } = diffLeadChanges(current as LeadSnapshot, body, { assigneeLabel, unitName });
    if (Object.keys(updates).length === 0) return NextResponse.json(current);

    const { data, error } = await supabase.from('leads').update(updates).eq('id', id).select().single();
    if (error) throw error;

    if (events.length > 0) {
      const { error: eventsError } = await admin.from('lead_events').insert(buildEventRows(events, { leadId: id, projectId, userId: user.id }));
      // El cambio ya está hecho: un historial que no se pudo escribir se avisa en el log, no tira la respuesta.
      if (eventsError) console.error('[leads PATCH] no se pudo escribir el historial', eventsError);
    }
    return NextResponse.json(data);
  } catch (e) {
    return serverError(e);
  }
}

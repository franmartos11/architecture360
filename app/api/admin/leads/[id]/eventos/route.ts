import { NextResponse } from 'next/server';
import { resolveProjectIdFromLead, requireProjectAccess } from '@/lib/supabase/require-project-access';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';
import { readJsonObject } from '@/lib/api-validate';
import { buildEventRows, validateNote, withArrival, type LeadEventKind } from '@/lib/lead-events';

type Params = { params: Promise<{ id: string }> };

const COLUMNS = 'id, kind, body, created_at, user_id';

// Historial de la consulta (gestores en adelante): del más nuevo al más viejo,
// con la llegada (de created_at y source) como último ítem, marcada synthetic.
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const projectId = await resolveProjectIdFromLead(id);
  if (!projectId) return NextResponse.json({ error: 'Lead no encontrado' }, { status: 404 });
  const access = await requireProjectAccess(projectId, { minRole: 'gestor' });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const { supabase } = access;

  const { data: lead, error: leadError } = await supabase.from('leads').select('created_at, source').eq('id', id).maybeSingle();
  if (leadError) return serverError(leadError);
  if (!lead) return NextResponse.json({ error: 'Lead no encontrado' }, { status: 404 });

  const { data, error } = await supabase.from('lead_events').select(COLUMNS).eq('lead_id', id).order('created_at', { ascending: false });
  if (error) return serverError(error);
  return NextResponse.json({
    events: withArrival((data ?? []) as { id: string; kind: LeadEventKind; body: string | null; created_at: string; user_id: string | null }[], {
      created_at: lead.created_at as string,
      source: (lead.source as string | null) ?? null,
    }),
  });
}

// Una nota a mano: { body } de 1 a 2000 caracteres. Se escribe con service role.
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const projectId = await resolveProjectIdFromLead(id);
  if (!projectId) return NextResponse.json({ error: 'Lead no encontrado' }, { status: 404 });
  const access = await requireProjectAccess(projectId, { minRole: 'gestor' });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const note = validateNote(raw.data.body);
  if ('error' in note) return NextResponse.json({ error: note.error }, { status: 400 });

  const [row] = buildEventRows([{ kind: 'nota', body: note.body }], { leadId: id, projectId, userId: access.user.id });
  const { data, error } = await createAdminClient().from('lead_events').insert(row).select(COLUMNS).single();
  if (error) return serverError(error);
  return NextResponse.json({ event: { ...data, synthetic: false } }, { status: 201 });
}

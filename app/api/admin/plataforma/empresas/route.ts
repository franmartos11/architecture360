import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { sanitizeText } from '@/lib/sanitize';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { buildPlatformOverview, OVERVIEW_DAYS } from '@/lib/platform-overview';

// Cuenta ocurrencias de company_id (pocas empresas: se cuenta en memoria, sin una consulta por empresa).
function countByCompany(rows: { company_id: unknown }[] | null): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of rows ?? []) {
    if (typeof r.company_id !== 'string') continue;
    counts.set(r.company_id, (counts.get(r.company_id) ?? 0) + 1);
  }
  return counts;
}

// Todas las empresas para el panel global (pendientes primero, después las
// más nuevas), cada una con sus proyectos, y el resumen de los últimos 30 días.
export async function GET() {
  if (!(await requirePlatformAdmin())) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  const admin = createAdminClient();
  const { data: companies, error } = await admin
    .from('companies')
    .select('id, name, status, max_projects, requested_by, request_note, approved_at, created_at')
    .order('created_at', { ascending: false });
  if (error) return serverError(error);

  const since = new Date(Date.now() - OVERVIEW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = new Date().toISOString();
  let projects: { id: string; name: string; slug: string; published: boolean | null; company_id: string }[];
  let leads: { project_id: string }[];
  let uncontacted: { project_id: string }[];
  let upcomingVisits: { project_id: string }[];
  try {
    // Sin .in(ids): se trae lo de toda la plataforma y el resumen descarta lo que no es de un proyecto con empresa.
    [projects, leads, uncontacted, upcomingVisits] = await Promise.all([
      fetchAll<{ id: string; name: string; slug: string; published: boolean | null; company_id: string }>((from, to) =>
        admin.from('projects').select('id, name, slug, published, company_id').not('company_id', 'is', null).order('id').range(from, to),
      ),
      fetchAll<{ project_id: string }>((from, to) =>
        admin.from('leads').select('project_id').gte('created_at', since).order('id').range(from, to),
      ),
      fetchAll<{ project_id: string }>((from, to) =>
        admin.from('leads').select('project_id').eq('status', 'nuevo').order('id').range(from, to),
      ),
      fetchAll<{ project_id: string }>((from, to) =>
        admin.from('wa_visitas').select('project_id').in('estado', ['agendada', 'confirmada']).gte('fin', nowIso).order('id').range(from, to),
      ),
    ]);
  } catch (e) {
    return serverError(e);
  }

  const { data: members, error: membersError } = await admin.from('company_members').select('company_id');
  if (membersError) return serverError(membersError);
  const { data: invitations, error: invitationsError } = await admin
    .from('company_invitations')
    .select('id, company_id, email, role, created_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (invitationsError) return serverError(invitationsError);
  const { data: quotaRows, error: quotaError } = await admin
    .from('company_quota_requests')
    .select('id, company_id, requested_max, note, created_at')
    .eq('status', 'pending');
  if (quotaError) return serverError(quotaError);
  // Hay a lo sumo un pedido pendiente por empresa (índice único parcial).
  const quotaByCompany = new Map(
    (quotaRows ?? []).map((q) => [
      q.company_id as string,
      { id: q.id as string, requestedMax: q.requested_max as number, note: (q.note as string | null) ?? null, createdAt: q.created_at as string },
    ]),
  );
  const memberCounts = countByCompany(members);

  const requesterIds = [...new Set((companies ?? []).map((c) => c.requested_by).filter((id): id is string => typeof id === 'string'))];
  const names = new Map<string, string | null>();
  if (requesterIds.length > 0) {
    const { data: profiles, error: profilesError } = await admin.from('profiles').select('id, display_name').in('id', requesterIds);
    if (profilesError) return serverError(profilesError);
    for (const p of profiles ?? []) names.set(p.id as string, (p.display_name as string | null) || null);
  }
  const emails = await emailsOfUsers(requesterIds);
  const { data: noteRows, error: notesError } = await admin
    .from('company_admin_notes')
    .select('company_id, contact_name, contact_email, contact_phone, notes, updated_at');
  if (notesError) return serverError(notesError);
  const notesByCompany = new Map(
    (noteRows ?? []).map((n) => [
      n.company_id as string,
      {
        contactName: (n.contact_name as string | null) ?? '',
        contactEmail: (n.contact_email as string | null) ?? '',
        contactPhone: (n.contact_phone as string | null) ?? '',
        notes: (n.notes as string | null) ?? '',
        updatedAt: n.updated_at as string,
      },
    ]),
  );

  const overview = buildPlatformOverview({
    companies: (companies ?? []).map((c) => ({ id: c.id as string, name: c.name as string, status: c.status as string, maxProjects: c.max_projects as number })),
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      published: p.published !== false,
      companyId: p.company_id,
    })),
    leads,
    uncontacted,
    upcomingVisits,
  });

  const list = (companies ?? []).map((c) => ({
    id: c.id as string,
    name: c.name as string,
    status: c.status as string,
    maxProjects: c.max_projects as number,
    projectCount: overview.projectsByCompany[c.id as string]?.length ?? 0,
    memberCount: memberCounts.get(c.id as string) ?? 0,
    requestedBy: c.requested_by
      ? { email: emails.get(c.requested_by as string) ?? null, displayName: names.get(c.requested_by as string) ?? null }
      : null,
    requestNote: (c.request_note as string | null) ?? null,
    createdAt: c.created_at as string,
    approvedAt: (c.approved_at as string | null) ?? null,
    invitations: (invitations ?? [])
      .filter((i) => i.company_id === c.id)
      .map((i) => ({ id: i.id as string, email: i.email as string, role: i.role as string, createdAt: i.created_at as string })),
    projects: overview.projectsByCompany[c.id as string] ?? [],
    quotaRequest: quotaByCompany.get(c.id as string) ?? null,
    adminNotes: notesByCompany.get(c.id as string) ?? null,
  }));

  // Pendientes primero; dentro de cada grupo, por fecha descendente.
  list.sort((a, b) => {
    const pa = a.status === 'pending' ? 0 : 1;
    const pb = b.status === 'pending' ? 0 : 1;
    return pa - pb || b.createdAt.localeCompare(a.createdAt);
  });

  const { totals, atLimit, quiet } = overview;
  const quotaRequests = list
    .filter((c) => c.quotaRequest)
    .map((c) => ({ companyId: c.id, companyName: c.name, requestedMax: c.quotaRequest!.requestedMax }));
  return NextResponse.json({ companies: list, summary: { days: OVERVIEW_DAYS, totals, atLimit, quiet, quotaRequests } });
}

const createSchema = z.object({
  name: z.string().transform((v) => sanitizeText(v, 120)).pipe(z.string().min(1, 'Poné el nombre de la empresa')),
  maxProjects: z.number().int('El cupo tiene que ser un número entero').min(0, 'El cupo no puede ser negativo'),
});

// El admin global crea una empresa: queda aprobada al instante y sin miembros
// (después se le suma gente con /empresas/[id]/miembros).
export async function POST(request: Request) {
  const platformAdmin = await requirePlatformAdmin();
  if (!platformAdmin) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, createSchema);
  if ('error' in parsed) return parsed.error;

  const { data, error } = await createAdminClient()
    .from('companies')
    .insert({
      name: parsed.data.name,
      status: 'approved',
      max_projects: parsed.data.maxProjects,
      approved_at: new Date().toISOString(),
      approved_by: platformAdmin.id,
    })
    .select('id')
    .single();
  if (error) return serverError(error);

  return NextResponse.json({ id: data.id }, { status: 201 });
}

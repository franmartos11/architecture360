import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { sanitizeText } from '@/lib/sanitize';

// Cuenta ocurrencias de company_id (pocas empresas: se cuenta en memoria, sin una consulta por empresa).
function countByCompany(rows: { company_id: unknown }[] | null): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of rows ?? []) {
    if (typeof r.company_id !== 'string') continue;
    counts.set(r.company_id, (counts.get(r.company_id) ?? 0) + 1);
  }
  return counts;
}

// Todas las empresas para el panel global: pendientes primero, después las más nuevas.
export async function GET() {
  if (!(await requirePlatformAdmin())) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  const admin = createAdminClient();
  const { data: companies, error } = await admin
    .from('companies')
    .select('id, name, status, max_projects, requested_by, request_note, approved_at, created_at')
    .order('created_at', { ascending: false });
  if (error) return serverError(error);

  const { data: projects, error: projectsError } = await admin.from('projects').select('company_id').not('company_id', 'is', null);
  if (projectsError) return serverError(projectsError);
  const { data: members, error: membersError } = await admin.from('company_members').select('company_id');
  if (membersError) return serverError(membersError);
  const { data: invitations, error: invitationsError } = await admin
    .from('company_invitations')
    .select('id, company_id, email, role, created_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (invitationsError) return serverError(invitationsError);
  const projectCounts = countByCompany(projects);
  const memberCounts = countByCompany(members);

  const requesterIds = [...new Set((companies ?? []).map((c) => c.requested_by).filter((id): id is string => typeof id === 'string'))];
  const names = new Map<string, string | null>();
  if (requesterIds.length > 0) {
    const { data: profiles, error: profilesError } = await admin.from('profiles').select('id, display_name').in('id', requesterIds);
    if (profilesError) return serverError(profilesError);
    for (const p of profiles ?? []) names.set(p.id as string, (p.display_name as string | null) || null);
  }
  const emails = await emailsOfUsers(requesterIds);

  const list = (companies ?? []).map((c) => ({
    id: c.id as string,
    name: c.name as string,
    status: c.status as string,
    maxProjects: c.max_projects as number,
    projectCount: projectCounts.get(c.id as string) ?? 0,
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
  }));

  // Pendientes primero; dentro de cada grupo, por fecha descendente.
  list.sort((a, b) => {
    const pa = a.status === 'pending' ? 0 : 1;
    const pb = b.status === 'pending' ? 0 : 1;
    return pa - pb || b.createdAt.localeCompare(a.createdAt);
  });

  return NextResponse.json({ companies: list });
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

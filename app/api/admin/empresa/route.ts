import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getMyCompany, requireCompanyAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { notCompanyAdmin } from '@/lib/company/responses';
import { sanitizeText } from '@/lib/sanitize';
import { isCompanyRole, type CompanyRole } from '@/lib/company-roles';

const patchSchema = z.object({
  name: z.string().transform((v) => sanitizeText(v, 120)).pipe(z.string().min(1, 'Poné el nombre de la empresa')),
});

// Ficha de la empresa para cualquier miembro: cupo, miembros con rol y, solo
// para administradores, las invitaciones pendientes.
export async function GET() {
  const mine = await getMyCompany();
  if (!mine) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!mine.company) return NextResponse.json({ error: 'No tenés empresa' }, { status: 404 });
  const { company } = mine;
  const isAdmin = company.role === 'administrador';

  // Las tablas de empresa y los perfiles ajenos no se leen con la sesión: service role,
  // siempre filtrando por la empresa de quien pide.
  const admin = createAdminClient();

  const { data: rows, error: membersError } = await admin
    .from('company_members')
    .select('user_id, role')
    .eq('company_id', company.id);
  if (membersError) return serverError(membersError);
  const members = (rows ?? []).filter((m) => isCompanyRole(m.role)) as { user_id: string; role: CompanyRole }[];
  const userIds = members.map((m) => m.user_id);

  const { data: profiles, error: profilesError } = await admin
    .from('profiles')
    .select('id, handle, display_name, avatar_image')
    .in('id', userIds);
  if (profilesError) return serverError(profilesError);
  const profileById = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  const { count, error: countError } = await admin
    .from('projects')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', company.id);
  if (countError) return serverError(countError);

  let invitations: { id: string; email: string; role: CompanyRole; createdAt: string }[] = [];
  if (isAdmin) {
    const { data: invRows, error: invError } = await admin
      .from('company_invitations')
      .select('id, email, role, created_at')
      .eq('company_id', company.id)
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    if (invError) return serverError(invError);
    invitations = (invRows ?? [])
      .filter((i) => isCompanyRole(i.role))
      .map((i) => ({ id: i.id as string, email: i.email as string, role: i.role as CompanyRole, createdAt: i.created_at as string }));
  }

  const emails = await emailsOfUsers(userIds);

  return NextResponse.json({
    company: { id: company.id, name: company.name, status: company.status, maxProjects: company.maxProjects, projectCount: count ?? 0 },
    role: company.role,
    members: members.map((m) => {
      const p = profileById.get(m.user_id);
      return {
        userId: m.user_id,
        email: emails.get(m.user_id) ?? null,
        displayName: (p?.display_name as string | null) ?? null,
        handle: (p?.handle as string | null) ?? null,
        avatarImage: (p?.avatar_image as string | null) ?? null,
        role: m.role,
      };
    }),
    invitations,
  });
}

// Renombrar la empresa.
export async function PATCH(request: Request) {
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, patchSchema);
  if ('error' in parsed) return parsed.error;

  const { error } = await createAdminClient().from('companies').update({ name: parsed.data.name }).eq('id', mine.company.id);
  if (error) return serverError(error);
  return NextResponse.json({ ok: true, name: parsed.data.name });
}

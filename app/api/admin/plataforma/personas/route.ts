import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';

const PER_PAGE = 1000;

// Todas las cuentas de Atrium con su nombre y empresa (panel global).
export async function GET() {
  if (!(await requirePlatformAdmin())) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  const admin = createAdminClient();

  const users: { id: string; email?: string; created_at: string; last_sign_in_at?: string | null }[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PER_PAGE });
    if (error) return serverError(error);
    users.push(...data.users);
    if (data.users.length < PER_PAGE) break;
  }

  const { data: profiles, error: profilesError } = await admin.from('profiles').select('id, display_name');
  if (profilesError) return serverError(profilesError);
  const { data: members, error: membersError } = await admin.from('company_members').select('user_id, role, company_id');
  if (membersError) return serverError(membersError);
  const { data: companies, error: companiesError } = await admin.from('companies').select('id, name');
  if (companiesError) return serverError(companiesError);

  const nameById = new Map((profiles ?? []).map((p) => [p.id as string, (p.display_name as string | null) || null]));
  const companyName = new Map((companies ?? []).map((c) => [c.id as string, c.name as string]));
  const memberByUser = new Map((members ?? []).map((m) => [m.user_id as string, m]));

  const people = users.map((u) => {
    const m = memberByUser.get(u.id);
    const name = m ? companyName.get(m.company_id as string) : undefined;
    return {
      id: u.id,
      email: u.email ?? null,
      displayName: nameById.get(u.id) ?? null,
      createdAt: u.created_at,
      lastSignInAt: u.last_sign_in_at ?? null,
      company: m && name !== undefined ? { id: m.company_id as string, name, role: m.role as string } : null,
    };
  });

  return NextResponse.json({ people });
}

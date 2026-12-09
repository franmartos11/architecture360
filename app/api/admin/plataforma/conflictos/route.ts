import { NextResponse } from 'next/server';
import { requirePlatformAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';

// Conflictos que dejó la migración a empresas (personas con rol en proyectos de otra empresa).
export async function GET() {
  if (!(await requirePlatformAdmin())) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from('company_migration_conflicts')
    .select('user_id, project_id, company_id, previous_role, created_at')
    .order('created_at', { ascending: false });
  if (error) return serverError(error);
  const conflicts = rows ?? [];

  const projectIds = [...new Set(conflicts.map((c) => c.project_id).filter((v): v is string => typeof v === 'string'))];
  const companyIds = [...new Set(conflicts.map((c) => c.company_id).filter((v): v is string => typeof v === 'string'))];
  const userIds = [...new Set(conflicts.map((c) => c.user_id as string))];

  const projectNames = new Map<string, string>();
  if (projectIds.length > 0) {
    const { data, error: e } = await admin.from('projects').select('id, name').in('id', projectIds);
    if (e) return serverError(e);
    for (const p of data ?? []) projectNames.set(p.id as string, p.name as string);
  }
  const companyNames = new Map<string, string>();
  if (companyIds.length > 0) {
    const { data, error: e } = await admin.from('companies').select('id, name').in('id', companyIds);
    if (e) return serverError(e);
    for (const c of data ?? []) companyNames.set(c.id as string, c.name as string);
  }
  const emails = await emailsOfUsers(userIds);

  return NextResponse.json({
    conflicts: conflicts.map((c) => ({
      userId: c.user_id as string,
      email: emails.get(c.user_id as string) ?? null,
      projectId: (c.project_id as string | null) ?? null,
      projectName: projectNames.get(c.project_id as string) ?? null,
      companyId: (c.company_id as string | null) ?? null,
      companyName: companyNames.get(c.company_id as string) ?? null,
      previousRole: (c.previous_role as string | null) ?? null,
      createdAt: c.created_at as string,
    })),
  });
}

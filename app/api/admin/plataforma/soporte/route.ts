import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { requirePlatformAdmin, getSupportSession, SUPPORT_HOURS } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ACTIVE_PROJECT_COOKIE } from '@/lib/supabase/require-project-access';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';

// Modo soporte del admin global: entrar a una empresa por 2 horas, salir, y
// el registro de las sesiones. La base da el acceso (project_role_rank).
// Spec: docs/superpowers/specs/2026-12-10-modo-soporte-design.md

const LOG_LIMIT = 50;
const NOT_FOUND = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });

// Entrar o salir deja de apuntar al proyecto en el que estaba parado.
async function clearActiveProject() {
  (await cookies()).delete(ACTIVE_PROJECT_COOKIE);
}

// Cierra toda sesión abierta del admin global (vencida o no).
function closeOpenSessions(userId: string) {
  return createAdminClient()
    .from('platform_support_sessions')
    .update({ ended_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('ended_at', null);
}

type CompanyName = { name: string };

export async function GET() {
  const user = await requirePlatformAdmin();
  if (!user) return NOT_FOUND();

  const { data, error } = await createAdminClient()
    .from('platform_support_sessions')
    .select('id, company_id, started_at, expires_at, ended_at, company:companies(name)')
    .order('started_at', { ascending: false })
    .limit(LOG_LIMIT);
  if (error) return serverError(error);

  const log = (data ?? []).map((r) => {
    const company = r.company as CompanyName | CompanyName[] | null;
    return {
      id: r.id as string,
      companyId: r.company_id as string,
      companyName: (Array.isArray(company) ? company[0]?.name : company?.name) ?? null,
      startedAt: r.started_at as string,
      expiresAt: r.expires_at as string,
      endedAt: (r.ended_at as string | null) ?? null,
    };
  });
  return NextResponse.json({ active: await getSupportSession(user), log });
}

const enterSchema = z.object({ companyId: z.uuid('Empresa inválida') });

export async function POST(request: Request) {
  const user = await requirePlatformAdmin();
  if (!user) return NOT_FOUND();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, enterSchema);
  if ('error' in parsed) return parsed.error;
  const { companyId } = parsed.data;

  const admin = createAdminClient();
  const { data: company, error: companyError } = await admin.from('companies').select('id, name').eq('id', companyId).maybeSingle();
  if (companyError) return serverError(companyError);
  if (!company) return NextResponse.json({ error: 'Esa empresa no existe.' }, { status: 404 });

  // Una sesión a la vez: entrar a otra empresa cierra la anterior.
  const { error: closeError } = await closeOpenSessions(user.id);
  if (closeError) return serverError(closeError);

  const expiresAt = new Date(Date.now() + SUPPORT_HOURS * 60 * 60 * 1000).toISOString();
  const { error } = await admin
    .from('platform_support_sessions')
    .insert({ user_id: user.id, company_id: companyId, expires_at: expiresAt });
  if (error) return serverError(error);

  await clearActiveProject();
  return NextResponse.json({ companyName: company.name, expiresAt }, { status: 201 });
}

export async function DELETE() {
  const user = await requirePlatformAdmin();
  if (!user) return NOT_FOUND();

  const { error } = await closeOpenSessions(user.id);
  if (error) return serverError(error);

  await clearActiveProject();
  return NextResponse.json({ success: true });
}

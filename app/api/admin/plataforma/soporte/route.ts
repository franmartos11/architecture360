import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { requirePlatformAdmin, SUPPORT_HOURS } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumn, loadPlatformSoporte } from '@/lib/platform-data';
import { ACTIVE_PROJECT_COOKIE } from '@/lib/supabase/require-project-access';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';

// Modo soporte del admin global: entrar a una empresa por 2 horas, salir, y
// el registro de las sesiones. La base da el acceso (project_role_rank).
// Spec: docs/superpowers/specs/2026-12-10-modo-soporte-design.md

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

export async function GET() {
  const user = await requirePlatformAdmin();
  if (!user) return NOT_FOUND();

  try {
    return NextResponse.json(await loadPlatformSoporte(user));
  } catch (err) {
    return serverError(err);
  }
}

const REASON_MAX = 200;
const enterSchema = z.object({ companyId: z.uuid('Empresa inválida'), reason: z.string().optional() });

// Motivo opcional: sin caracteres de control ni espacios repetidos, hasta 200; vacío → null.
function cleanReason(v: string | undefined): string | null {
  const t = (v ?? '').replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, REASON_MAX).trim();
  return t || null;
}

export async function POST(request: Request) {
  const user = await requirePlatformAdmin();
  if (!user) return NOT_FOUND();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, enterSchema);
  if ('error' in parsed) return parsed.error;
  const { companyId } = parsed.data;
  const reason = cleanReason(parsed.data.reason);

  const admin = createAdminClient();
  const { data: company, error: companyError } = await admin.from('companies').select('id, name').eq('id', companyId).maybeSingle();
  if (companyError) return serverError(companyError);
  if (!company) return NextResponse.json({ error: 'Esa empresa no existe.' }, { status: 404 });

  // Una sesión a la vez: entrar a otra empresa cierra la anterior.
  const { error: closeError } = await closeOpenSessions(user.id);
  if (closeError) return serverError(closeError);

  const expiresAt = new Date(Date.now() + SUPPORT_HOURS * 60 * 60 * 1000).toISOString();
  const base = { user_id: user.id, company_id: companyId, expires_at: expiresAt };
  const insert = (row: Record<string, unknown>) => admin.from('platform_support_sessions').insert(row);
  // `reason` solo viaja si hay motivo; si la columna todavía no existe, se entra igual sin él.
  let { error } = await insert(reason ? { ...base, reason } : base);
  if (error && reason && isMissingColumn(error)) ({ error } = await insert(base));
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

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, uuidSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { COMPANY_ROLES, isCompanyRole } from '@/lib/company-roles';

const notFound = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });

// Rescate del admin global: saca a una persona de su empresa (sea cual sea el
// estado) para que pueda volver a pedir acceso o aceptar otra invitación. A
// diferencia de /api/admin/empresa/miembros, NO chequea que quede un
// administrador: puede ser justamente el único de una empresa bloqueada.
export async function DELETE(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  if (!(await requirePlatformAdmin())) return notFound();

  const { userId } = await params;
  if (!uuidSchema.safeParse(userId).success) return notFound();

  const { data, error } = await createAdminClient()
    .from('company_members')
    .delete()
    .eq('user_id', userId)
    .select('user_id');
  if (error) return serverError(error);
  if (!data || data.length === 0) return notFound();

  return NextResponse.json({ ok: true });
}

const roleSchema = z.object({
  role: z.string().refine(isCompanyRole, { message: `Rol inválido (${COMPANY_ROLES.join(', ')})` }),
});

// El admin global cambia el rol de una persona en su empresa. Como sacar, no
// chequea que quede un administrador: el admin global es el rescate.
export async function PATCH(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  if (!(await requirePlatformAdmin())) return notFound();

  const { userId } = await params;
  if (!uuidSchema.safeParse(userId).success) return notFound();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, roleSchema);
  if ('error' in parsed) return parsed.error;

  const { data, error } = await createAdminClient()
    .from('company_members')
    .update({ role: parsed.data.role })
    .eq('user_id', userId)
    .select('user_id');
  if (error) return serverError(error);
  if (!data || data.length === 0) return notFound();

  return NextResponse.json({ ok: true });
}

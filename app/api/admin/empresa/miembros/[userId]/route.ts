import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireCompanyAdmin } from '@/lib/company/server';
import { notCompanyAdmin, LAST_ADMIN_ERROR } from '@/lib/company/responses';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, uuidSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { COMPANY_ROLES, isCompanyRole, wouldLeaveNoAdmin, type CompanyRole } from '@/lib/company-roles';

type CompanyAdmin = NonNullable<Awaited<ReturnType<typeof requireCompanyAdmin>>>;

const notFound = () => NextResponse.json({ error: 'Miembro no encontrado' }, { status: 404 });

const bodySchema = z.object({
  role: z.string().refine(isCompanyRole, { message: `Rol inválido (${COMPANY_ROLES.join(', ')})` }),
});

// Cambiar rol o sacar a un miembro: ambos chequean que el miembro sea de la
// empresa de quien pide y que la empresa no se quede sin administrador.
// Un administrador puede hacérselo a sí mismo mientras quede otro.
async function change(mine: CompanyAdmin, userId: string, newRole: CompanyRole | null) {
  if (!uuidSchema.safeParse(userId).success) return notFound();

  const admin = createAdminClient();
  const { data, error } = await admin.from('company_members').select('user_id, role').eq('company_id', mine.company.id);
  if (error) return serverError(error);
  const members = (data ?? []).filter((m) => isCompanyRole(m.role)) as { user_id: string; role: CompanyRole }[];

  if (!members.some((m) => m.user_id === userId)) return notFound();
  if (wouldLeaveNoAdmin(members, { userId, newRole })) {
    return NextResponse.json({ error: LAST_ADMIN_ERROR }, { status: 409 });
  }

  const query = admin.from('company_members');
  const { error: writeError } = newRole
    ? await query.update({ role: newRole }).eq('company_id', mine.company.id).eq('user_id', userId)
    : await query.delete().eq('company_id', mine.company.id).eq('user_id', userId);
  if (writeError) return serverError(writeError);

  return NextResponse.json({ ok: true });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  // El 403 va antes que la validación del body, para no filtrar nada a quien no es administrador.
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();
  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  return change(mine, (await params).userId, parsed.data.role as CompanyRole);
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();
  return change(mine, (await params).userId, null);
}

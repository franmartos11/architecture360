import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

export interface MemberAccount { email: string | null; lastSignInAt: string | null }

/** La función no está en la base (falta correr schema.sql). */
const sinFuncion = (code?: string) => code === 'PGRST202' || code === '42883';

/**
 * Mail y último ingreso de los miembros de una empresa (viven en Auth). Una
 * sola lectura con company_member_accounts; si la base todavía no la tiene,
 * o falla, cae a pedir cada usuario a Auth. Quien no se pudo leer queda sin
 * mail ni último ingreso (la pantalla muestra su nombre).
 */
export async function loadMemberAccounts(companyId: string, userIds: string[]): Promise<Map<string, MemberAccount>> {
  const out = new Map<string, MemberAccount>();
  if (userIds.length === 0) return out;
  const admin = createAdminClient();

  const { data, error } = await admin.rpc('company_member_accounts', { p_company: companyId });
  if (!error) {
    const byId = new Map(((data ?? []) as { user_id: string; email: string | null; last_sign_in_at: string | null }[])
      .map((r) => [r.user_id, { email: r.email ?? null, lastSignInAt: r.last_sign_in_at ?? null }]));
    for (const id of userIds) out.set(id, byId.get(id) ?? { email: null, lastSignInAt: null });
    return out;
  }
  if (!sinFuncion(error.code)) console.error('[loadMemberAccounts] company_member_accounts', error);

  const users = await Promise.allSettled(userIds.map((id) => admin.auth.admin.getUserById(id)));
  userIds.forEach((id, i) => {
    const r = users[i];
    const user = r.status === 'fulfilled' && !r.value.error ? r.value.data?.user : null;
    if (!user) console.error('[loadMemberAccounts] no se pudo leer el usuario', id, r.status === 'rejected' ? r.reason : r.value.error);
    out.set(id, { email: user?.email ?? null, lastSignInAt: user?.last_sign_in_at ?? null });
  });
  return out;
}

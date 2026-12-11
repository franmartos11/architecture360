import 'server-only';
import type { MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';

const SALES_ROLES = ['administrador', 'gestor'] as const;
type SalesRole = (typeof SALES_ROLES)[number];
const isSalesRole = (r: unknown): r is SalesRole => r === 'administrador' || r === 'gestor';

export interface EquipoMember { userId: string; name: string; role: SalesRole }

/**
 * Quiénes pueden ser responsables de una consulta o acompañar una visita:
 * administradores y gestores de `company` (en modo soporte, la atendida). Nombre
 * del perfil; solo a quien no tiene nombre se le busca el mail en Auth (lo de
 * antes de la @). Lo usan /api/admin/empresa/equipo y la página de Consultas.
 */
export async function loadEquipo(company: MyCompany): Promise<{ members: EquipoMember[] }> {
  // Service role, siempre filtrando por la empresa de quien pide.
  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from('company_members')
    .select('user_id, role')
    .eq('company_id', company.id)
    .in('role', [...SALES_ROLES]);
  if (error) throw error;
  const members = (rows ?? []).filter((m) => isSalesRole(m.role)) as { user_id: string; role: SalesRole }[];
  if (members.length === 0) return { members: [] };

  const { data: profiles, error: profilesError } = await admin
    .from('profiles')
    .select('id, display_name, handle')
    .in('id', members.map((m) => m.user_id));
  if (profilesError) throw profilesError;
  const profileById = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  const profileName = (id: string) => {
    const p = profileById.get(id);
    return ((p?.display_name as string | null) || (p?.handle as string | null) || '').trim();
  };

  // Sin nombre en el perfil: lo de antes de la @ del mail (Auth), solo para esos miembros.
  // Si la lectura falla, queda "Sin nombre".
  const unnamed = members.filter((m) => !profileName(m.user_id)).map((m) => m.user_id);
  const lookups = await Promise.allSettled(unnamed.map((id) => admin.auth.admin.getUserById(id)));
  const emailName = new Map<string, string>();
  unnamed.forEach((id, i) => {
    const r = lookups[i];
    const email = r.status === 'fulfilled' && !r.value.error ? r.value.data?.user?.email : null;
    const local = (email ?? '').split('@')[0].trim();
    if (local) emailName.set(id, local);
  });

  const out = members.map((m) => ({
    userId: m.user_id,
    name: profileName(m.user_id) || emailName.get(m.user_id) || 'Sin nombre',
    role: m.role,
  }));
  out.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return { members: out };
}

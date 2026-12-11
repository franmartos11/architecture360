import 'server-only';
import type { MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isCompanyRole, type CompanyRole } from '@/lib/company-roles';
import { loadReparto, type Reparto } from '@/lib/company/reparto';
import { loadCargas, type Carga } from '@/lib/company/cargas';

export interface EmpresaMember {
  userId: string;
  email: string | null;
  displayName: string | null;
  handle: string | null;
  avatarImage: string | null;
  role: CompanyRole;
  lastSignInAt: string | null;
}

export interface EmpresaData {
  company: { id: string; name: string; status: 'pending' | 'approved' | 'blocked'; maxProjects: number; projectCount: number };
  role: CompanyRole;
  members: EmpresaMember[];
  invitations: { id: string; email: string; role: CompanyRole; createdAt: string }[];
  /** Reparto automático de consultas; null si la base todavía no lo tiene (falta correr schema.sql). */
  reparto: Reparto | null;
  /** Consultas abiertas por responsable (solo quien tiene alguna); null si quien mira es editor (no ve consultas). */
  cargas: Record<string, Carga> | null;
}

/**
 * Ficha de la empresa (cupo, miembros con rol e, solo para administradores, las
 * invitaciones pendientes): la usan la ruta GET /api/admin/empresa y la página
 * (servidor). Las tablas de empresa y los perfiles ajenos no se leen con la
 * sesión: service role, siempre filtrando por la empresa de quien pide. Tira el
 * error de la base.
 */
export async function loadEmpresa(company: MyCompany): Promise<EmpresaData> {
  const isAdmin = company.role === 'administrador';
  const admin = createAdminClient();

  const { data: rows, error: membersError } = await admin
    .from('company_members')
    .select('user_id, role')
    .eq('company_id', company.id);
  if (membersError) throw membersError;
  const members = (rows ?? []).filter((m) => isCompanyRole(m.role)) as { user_id: string; role: CompanyRole }[];
  const userIds = members.map((m) => m.user_id);

  // Todo lo que sigue depende solo de la lista de miembros: en paralelo.
  const [profilesRes, countRes, invitationsRes, authUsers, reparto, cargas] = await Promise.all([
    admin.from('profiles').select('id, handle, display_name, avatar_image').in('id', userIds),
    admin.from('projects').select('id', { count: 'exact', head: true }).eq('company_id', company.id),
    isAdmin
      ? admin
          .from('company_invitations')
          .select('id, email, role, created_at')
          .eq('company_id', company.id)
          .eq('status', 'pending')
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: null, error: null }),
    // Mail y último ingreso: solo están en Auth. Una lectura por miembro sirve para los
    // dos; si falla, ese miembro queda sin mail (se muestra su nombre) y sin último ingreso.
    Promise.allSettled(userIds.map((id) => admin.auth.admin.getUserById(id))),
    loadReparto(company.id),
    company.role === 'editor' ? Promise.resolve(null) : loadCargas(company.id),
  ]);
  if (profilesRes.error) throw profilesRes.error;
  if (countRes.error) throw countRes.error;
  if (invitationsRes.error) throw invitationsRes.error;

  const profileById = new Map((profilesRes.data ?? []).map((p) => [p.id as string, p]));
  const invitations = (invitationsRes.data ?? [])
    .filter((i) => isCompanyRole(i.role))
    .map((i) => ({ id: i.id as string, email: i.email as string, role: i.role as CompanyRole, createdAt: i.created_at as string }));

  const authById = new Map<string, { email: string | null; lastSignInAt: string | null }>();
  userIds.forEach((id, i) => {
    const r = authUsers[i];
    const user = r.status === 'fulfilled' && !r.value.error ? r.value.data?.user : null;
    if (!user) console.error('[loadEmpresa] no se pudo leer el usuario', id, r.status === 'rejected' ? r.reason : r.value.error);
    authById.set(id, { email: user?.email ?? null, lastSignInAt: user?.last_sign_in_at ?? null });
  });

  return {
    company: { id: company.id, name: company.name, status: company.status, maxProjects: company.maxProjects, projectCount: countRes.count ?? 0 },
    role: company.role,
    members: members.map((m) => {
      const p = profileById.get(m.user_id);
      return {
        userId: m.user_id,
        email: authById.get(m.user_id)?.email ?? null,
        displayName: (p?.display_name as string | null) ?? null,
        handle: (p?.handle as string | null) ?? null,
        avatarImage: (p?.avatar_image as string | null) ?? null,
        role: m.role,
        lastSignInAt: authById.get(m.user_id)?.lastSignInAt ?? null,
      };
    }),
    invitations,
    reparto,
    cargas,
  };
}

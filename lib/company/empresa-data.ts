import 'server-only';
import type { MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isCompanyRole, type CompanyRole, type CompanyStatus } from '@/lib/company-roles';
import { faltaColumna, loadReparto, type MiembroTurno, type Reparto } from '@/lib/company/reparto';
import { loadPendingQuotaRequest, type QuotaRequest } from '@/lib/company/quota-request';
import { loadCargas, type Carga } from '@/lib/company/cargas';
import { loadMemberAccounts } from '@/lib/company/member-accounts';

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
  company: { id: string; name: string; status: CompanyStatus; maxProjects: number; projectCount: number };
  role: CompanyRole;
  members: EmpresaMember[];
  /** lastSentAt: el último reenvío (null si nunca se reenvió, o si la base todavía no tiene la columna). */
  invitations: { id: string; email: string; role: CompanyRole; createdAt: string; lastSentAt: string | null }[];
  /** Reparto automático de consultas; null si la base todavía no lo tiene (falta correr schema.sql). */
  reparto: Reparto | null;
  /** Consultas abiertas por responsable (solo quien tiene alguna); null si quien mira es editor (no ve consultas). */
  cargas: Record<string, Carga> | null;
  /** El pedido de cupo pendiente (solo para administradores de una empresa aprobada; si no, null). */
  quotaRequest: QuotaRequest | null;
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

  // Los miembros con las columnas del turno, de una vez (el reparto las usa); si la base
  // todavía no las tiene, sin ellas y sin reparto.
  type Fila = { user_id: string; role: CompanyRole } & Partial<Omit<MiembroTurno, 'user_id'>>;
  const leerMiembros = (columns: string) => admin.from('company_members').select(columns).eq('company_id', company.id);
  let res = await leerMiembros('user_id, role, recibe_consultas, ultima_consulta_at, created_at');
  const conReparto = !(res.error && faltaColumna(res.error));
  if (!conReparto) res = await leerMiembros('user_id, role');
  if (res.error) throw res.error;
  const members = ((res.data ?? []) as unknown as Fila[]).filter((m) => isCompanyRole(m.role));
  const userIds = members.map((m) => m.user_id);
  const ventas = members.filter((m) => m.role !== 'editor') as MiembroTurno[];

  // Las invitaciones pendientes (solo las ve un administrador), con el último reenvío; si la
  // base todavía no tiene esa columna, sin él.
  const leerInvitaciones = async () => {
    const leer = (columns: string) => admin.from('company_invitations').select(columns)
      .eq('company_id', company.id).eq('status', 'pending').order('created_at', { ascending: true });
    const r = await leer('id, email, role, created_at, last_sent_at');
    return r.error && faltaColumna(r.error) ? leer('id, email, role, created_at') : r;
  };

  // Todo lo que sigue depende solo de la lista de miembros: en paralelo.
  const [profilesRes, countRes, invitationsRes, accounts, reparto, cargas, quotaRequest] = await Promise.all([
    admin.from('profiles').select('id, handle, display_name, avatar_image').in('id', userIds),
    admin.from('projects').select('id', { count: 'exact', head: true }).eq('company_id', company.id),
    isAdmin ? leerInvitaciones() : Promise.resolve({ data: null, error: null }),
    // Mail y último ingreso: solo están en Auth.
    loadMemberAccounts(company.id, userIds),
    conReparto ? loadReparto(company.id, ventas) : Promise.resolve(null),
    company.role === 'editor' ? Promise.resolve(null) : loadCargas(company.id),
    isAdmin && company.status === 'approved' ? loadPendingQuotaRequest(company.id) : Promise.resolve(null),
  ]);
  if (profilesRes.error) throw profilesRes.error;
  if (countRes.error) throw countRes.error;
  if (invitationsRes.error) throw invitationsRes.error;

  const profileById = new Map((profilesRes.data ?? []).map((p) => [p.id as string, p]));
  type FilaInvitacion = { id: string; email: string; role: string; created_at: string; last_sent_at?: string | null };
  const invitations = ((invitationsRes.data ?? []) as unknown as FilaInvitacion[])
    .filter((i) => isCompanyRole(i.role))
    .map((i) => ({ id: i.id, email: i.email, role: i.role as CompanyRole, createdAt: i.created_at, lastSentAt: i.last_sent_at ?? null }));

  return {
    company: { id: company.id, name: company.name, status: company.status, maxProjects: company.maxProjects, projectCount: countRes.count ?? 0 },
    role: company.role,
    members: members.map((m) => {
      const p = profileById.get(m.user_id);
      return {
        userId: m.user_id,
        email: accounts.get(m.user_id)?.email ?? null,
        displayName: (p?.display_name as string | null) ?? null,
        handle: (p?.handle as string | null) ?? null,
        avatarImage: (p?.avatar_image as string | null) ?? null,
        role: m.role,
        lastSignInAt: accounts.get(m.user_id)?.lastSignInAt ?? null,
      };
    }),
    invitations,
    reparto,
    cargas,
    quotaRequest,
  };
}

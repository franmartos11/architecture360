// Roles de una persona dentro de su empresa. Se traducen a rol de proyecto
// (administrador → dueño) para reutilizar hasRole y las políticas existentes.
import type { ProjectRole } from './project-roles';

export type CompanyRole = 'administrador' | 'gestor' | 'editor';
export type CompanyStatus = 'pending' | 'approved' | 'blocked' | 'trial';

export const COMPANY_ROLES: readonly CompanyRole[] = ['administrador', 'gestor', 'editor'];

export const COMPANY_ROLE_LABELS: Record<CompanyRole, string> = {
  administrador: 'Administrador',
  gestor: 'Gestor',
  editor: 'Editor',
};

export function isCompanyRole(v: unknown): v is CompanyRole {
  return typeof v === 'string' && (COMPANY_ROLES as readonly string[]).includes(v);
}

export function companyRoleToProjectRole(role: CompanyRole): ProjectRole {
  return role === 'administrador' ? 'dueño' : role;
}

type Member = { user_id: string; role: CompanyRole };

/** true si aplicar el cambio dejaría a la empresa sin administrador (newRole null = sacarlo). */
export function wouldLeaveNoAdmin(
  members: Member[],
  change: { userId: string; newRole: CompanyRole | null },
): boolean {
  const admins = members.filter(
    (m) => (m.user_id === change.userId ? change.newRole : m.role) === 'administrador',
  );
  return admins.length === 0;
}

export type AddToCompanyDecision =
  | { kind: 'add' }
  | { kind: 'already' }
  | { kind: 'move'; deleteOldCompany: boolean }
  | { kind: 'lastAdmin' }
  | { kind: 'onlyPersonWithProjects' };

/**
 * Qué pasa cuando el admin global suma a una persona a una empresa. Si ya
 * está en otra, se mueve (sus proyectos quedan allá), salvo que esa empresa
 * se quede sin administrador con gente adentro, o sin nadie con proyectos.
 * Si queda vacía y sin proyectos (p. ej. un pedido pendiente), se borra.
 */
export function decideAddToCompany(
  userId: string,
  targetCompanyId: string,
  current: { companyId: string; members: Member[]; projectCount: number } | null,
): AddToCompanyDecision {
  if (!current) return { kind: 'add' };
  if (current.companyId === targetCompanyId) return { kind: 'already' };
  const others = current.members.filter((m) => m.user_id !== userId);
  if (others.length === 0) {
    return current.projectCount > 0 ? { kind: 'onlyPersonWithProjects' } : { kind: 'move', deleteOldCompany: true };
  }
  if (wouldLeaveNoAdmin(current.members, { userId, newRole: null })) return { kind: 'lastAdmin' };
  return { kind: 'move', deleteOldCompany: false };
}

/** Quién recibe los leads de la empresa: administradores primero, después gestores. */
export function companyLeadRecipientIds(members: Member[]): string[] {
  const ids = [
    ...members.filter((m) => m.role === 'administrador'),
    ...members.filter((m) => m.role === 'gestor'),
  ].map((m) => m.user_id);
  return [...new Set(ids)];
}

/**
 * Texto de cupo lleno. Lo usan las rutas (mapQuotaError) y la pantalla de
 * proyectos; vive acá porque este módulo no es solo de servidor.
 */
export function quotaReachedMessage(maxProjects?: number): string {
  const limite = maxProjects === undefined ? 'proyectos' : `${maxProjects} ${maxProjects === 1 ? 'proyecto' : 'proyectos'}`;
  return `Llegaste al límite de ${limite} de tu empresa. Escribinos para ampliarlo.`;
}

/**
 * Por qué la pantalla de proyectos no deja crear uno: 'role' (solo un
 * administrador crea), 'quota' (cupo lleno), 'trial_expired' (prueba vencida,
 * antes que el cupo), 'trial_quota' (prueba con el cupo lleno: se sigue
 * pasando a cliente, no pidiendo cupo) o null. Sin datos de empresa no frena:
 * decide el servidor.
 */
export function newProjectBlocker(
  company: { role: CompanyRole; projectCount: number; maxProjects: number; support?: boolean; trial?: { expired: boolean } } | null,
): 'support' | 'role' | 'trial_expired' | 'trial_quota' | 'quota' | null {
  if (!company) return null;
  // Modo soporte: en otra empresa no se crean proyectos (la base tampoco deja).
  if (company.support) return 'support';
  if (company.role !== 'administrador') return 'role';
  if (company.trial?.expired) return 'trial_expired';
  if (company.projectCount >= company.maxProjects) return company.trial ? 'trial_quota' : 'quota';
  return null;
}

/**
 * Filtro de PostgREST (.or) para fuentes y temas guardados con empresa: los
 * de la empresa más los propios de antes de migrar (sin company_id), que si
 * no dejarían de verse al entrar a una empresa. La RLS permite lo mismo.
 */
export function companyOrLegacyOwnerFilter(companyId: string, userId: string): string {
  return `company_id.eq.${companyId},and(company_id.is.null,owner_id.eq.${userId})`;
}

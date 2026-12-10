import 'server-only';
import type { User } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { isCompanyRole, quotaReachedMessage, type CompanyRole, type CompanyStatus } from '@/lib/company-roles';
import { isPlatformAdminEmail } from '@/lib/platform-admin';

export interface MyCompany {
  id: string;
  name: string;
  status: CompanyStatus;
  maxProjects: number;
  role: CompanyRole;
}

interface CompanyRow {
  id: string;
  name: string;
  status: CompanyStatus;
  max_projects: number;
}

// Empresa de la sesión actual. Una sola consulta con el cliente de sesión:
// la RLS deja leer la fila propia de company_members y la de su empresa.
// null = sin sesión; company null = con sesión pero sin empresa.
export async function getMyCompany(): Promise<{ user: User; company: MyCompany | null } | null> {
  const user = await getRequestUser();
  if (!user) return null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('company_members')
    .select('role, company:companies(id, name, status, max_projects)')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) console.error('[getMyCompany] no se pudo leer la empresa:', error);

  const row = data as { role: unknown; company: CompanyRow | CompanyRow[] | null } | null;
  // Según cómo infiera PostgREST la relación, el embed llega objeto o arreglo.
  const company = Array.isArray(row?.company) ? row.company[0] : row?.company;
  if (!row || !company || !isCompanyRole(row.role)) return { user, company: null };

  return {
    user,
    company: {
      id: company.id,
      name: company.name,
      status: company.status,
      maxProjects: company.max_projects,
      role: row.role,
    },
  };
}

// Administrador de una empresa aprobada (los gestos de administración: miembros, invitaciones).
export async function requireCompanyAdmin(): Promise<{ user: User; company: MyCompany } | null> {
  const mine = await getMyCompany();
  if (!mine?.company) return null;
  if (mine.company.status !== 'approved' || mine.company.role !== 'administrador') return null;
  return { user: mine.user, company: mine.company };
}

// Admin global de la plataforma (panel de empresas).
export async function requirePlatformAdmin(): Promise<User | null> {
  const user = await getRequestUser();
  if (!user || !isPlatformAdminEmail(user.email)) return null;
  return user;
}

// ─── Modo soporte ─────────────────────────────────────────────────────
// Spec: docs/superpowers/specs/2026-12-10-modo-soporte-design.md
export const SUPPORT_HOURS = 2;

export interface SupportSession {
  id: string;
  companyId: string;
  companyName: string;
  companyStatus: CompanyStatus;
  maxProjects: number;
  expiresAt: string;
}

type CompanyEmbed = { name: string; status: CompanyStatus; max_projects: number };

// Sesión de soporte abierta y sin vencer del admin global, o null. Cualquier
// error (p. ej. la tabla todavía no existe en la base) cuenta como "sin
// sesión": el panel sigue andando como siempre.
export async function getSupportSession(user: Pick<User, 'id' | 'email'> | null): Promise<SupportSession | null> {
  if (!user || !isPlatformAdminEmail(user.email)) return null;
  const { data, error } = await createAdminClient()
    .from('platform_support_sessions')
    .select('id, company_id, expires_at, company:companies(name, status, max_projects)')
    .eq('user_id', user.id)
    .is('ended_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error('[getSupportSession] no se pudo leer la sesión de soporte:', error);
    return null;
  }
  const row = data as { id: string; company_id: string; expires_at: string; company: CompanyEmbed | CompanyEmbed[] | null } | null;
  const company = Array.isArray(row?.company) ? row.company[0] : row?.company;
  if (!row || !company) return null;
  return {
    id: row.id,
    companyId: row.company_id,
    companyName: company.name,
    companyStatus: company.status,
    maxProjects: company.max_projects,
    expiresAt: row.expires_at,
  };
}

// La empresa con la que se está trabajando: la de la sesión de soporte (como
// administrador) si el admin global tiene una abierta, o la propia. null = sin sesión.
export async function getWorkingCompany(): Promise<{ user: User; company: MyCompany | null; support: SupportSession | null } | null> {
  const mine = await getMyCompany();
  if (!mine) return null;
  const support = await getSupportSession(mine.user);
  if (!support) return { ...mine, support: null };
  return {
    user: mine.user,
    company: {
      id: support.companyId,
      name: support.companyName,
      status: support.companyStatus,
      maxProjects: support.maxProjects,
      role: 'administrador',
    },
    support,
  };
}

// Traduce los errores de los triggers de cupo a un 403 en castellano.
// Se usa includes por si PostgREST agrega contexto al mensaje. Con
// maxProjects, el texto de cupo dice el número.
export function mapQuotaError(error: { message?: string } | null, maxProjects?: number): NextResponse | null {
  const message = error?.message ?? '';
  if (message.includes('CUPO_AGOTADO')) {
    return NextResponse.json({ error: quotaReachedMessage(maxProjects) }, { status: 403 });
  }
  if (message.includes('EMPRESA_NO_APROBADA')) {
    return NextResponse.json({ error: 'Tu empresa todavía no está aprobada.' }, { status: 403 });
  }
  return null;
}

// Mails de una lista de usuarios (para listados). Los que fallen se omiten.
export async function emailsOfUsers(userIds: string[]): Promise<Map<string, string>> {
  const emails = new Map<string, string>();
  if (userIds.length === 0) return emails;

  const admin = createAdminClient();
  await Promise.all(
    userIds.map(async (id) => {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error || !data.user?.email) {
        if (error) console.error('[emailsOfUsers] no se pudo leer el usuario', id, error);
        return;
      }
      emails.set(id, data.user.email);
    })
  );
  return emails;
}

// Cuenta con ese mail (comparado en minúsculas), o null. Supabase no busca
// por mail: se recorren las páginas de usuarios, como el panel de personas.
export async function findUserByEmail(email: string): Promise<{ id: string; email: string } | null> {
  const target = email.trim().toLowerCase();
  const admin = createAdminClient();
  const PER_PAGE = 1000;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PER_PAGE });
    if (error) throw error;
    const found = data.users.find((u) => u.email?.toLowerCase() === target);
    if (found) return { id: found.id, email: found.email as string };
    if (data.users.length < PER_PAGE) return null;
  }
}

import 'server-only';
import { cache } from 'react';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser, type SessionUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { isCompanyRole, quotaReachedMessage, type CompanyRole, type CompanyStatus } from '@/lib/company-roles';
import { companyCanEdit } from '@/lib/trial';
import { isPlatformAdminEmail } from '@/lib/platform-admin';

export interface MyCompany {
  id: string;
  name: string;
  status: CompanyStatus;
  maxProjects: number;
  role: CompanyRole;
  trialEndsAt: string | null;
}

interface CompanyRow {
  id: string;
  name: string;
  status: CompanyStatus;
  max_projects: number;
  trial_ends_at: string | null;
}

// Empresa de la sesión actual. Una sola consulta con el cliente de sesión:
// la RLS deja leer la fila propia de company_members y la de su empresa.
// null = sin sesión; company null = con sesión pero sin empresa.
export const getMyCompany = cache(async (): Promise<{ user: SessionUser; company: MyCompany | null } | null> => {
  const user = await getSessionUser();
  if (!user) return null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('company_members')
    .select('role, company:companies(id, name, status, max_projects, trial_ends_at)')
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
      trialEndsAt: company.trial_ends_at ?? null,
    },
  };
});

// Administrador de una empresa aprobada (los gestos de administración: miembros, invitaciones).
export async function requireCompanyAdmin(): Promise<{ user: SessionUser; company: MyCompany } | null> {
  const mine = await getMyCompany();
  if (!mine?.company) return null;
  if (!companyCanEdit(mine.company.status) || mine.company.role !== 'administrador') return null;
  return { user: mine.user, company: mine.company };
}

// Admin global de la plataforma (panel de empresas).
export async function requirePlatformAdmin(): Promise<SessionUser | null> {
  const user = await getSessionUser();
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
  trialEndsAt: string | null;
  expiresAt: string;
}

type CompanyEmbed = { name: string; status: CompanyStatus; max_projects: number; trial_ends_at?: string | null };

// Sesión de soporte abierta y sin vencer del admin global, o null. Cualquier
// error (p. ej. la tabla todavía no existe en la base) cuenta como "sin
// sesión": el panel sigue andando como siempre.
// La clave del cache es (id, email): el objeto usuario cambia de identidad entre llamadas.
const supportSessionFor = cache(async (userId: string, email: string | undefined): Promise<SupportSession | null> => {
  if (!isPlatformAdminEmail(email)) return null;
  const { data, error } = await createAdminClient()
    .from('platform_support_sessions')
    .select('id, company_id, expires_at, company:companies(name, status, max_projects, trial_ends_at)')
    .eq('user_id', userId)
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
    trialEndsAt: company.trial_ends_at ?? null,
    expiresAt: row.expires_at,
  };
});

export async function getSupportSession(user: SessionUser | null): Promise<SupportSession | null> {
  if (!user) return null;
  return supportSessionFor(user.id, user.email);
}

// La empresa con la que se está trabajando: la de la sesión de soporte (como
// administrador) si el admin global tiene una abierta, o la propia. null = sin sesión.
// Las dos lecturas necesitan solo al usuario (cacheado por request): van en paralelo.
export const getWorkingCompany = cache(async (): Promise<{ user: SessionUser; company: MyCompany | null; support: SupportSession | null } | null> => {
  const user = await getSessionUser();
  if (!user) return null;
  const [mine, support] = await Promise.all([getMyCompany(), getSupportSession(user)]);
  if (!mine) return null;
  if (!support) return { ...mine, support: null };
  return {
    user: mine.user,
    company: {
      id: support.companyId,
      name: support.companyName,
      status: support.companyStatus,
      maxProjects: support.maxProjects,
      role: 'administrador',
      trialEndsAt: support.trialEndsAt,
    },
    support,
  };
});

// Acceso de administradores y gestores de la empresa de trabajo (Tablero,
// Consultas, Visitas). En modo soporte vale la empresa de la sesión aunque no
// esté aprobada. O devuelve `working`, o la respuesta de error lista para devolver.
export async function requireSalesCompany(): Promise<
  { working: { user: SessionUser; company: MyCompany; support: SupportSession | null } } | { response: NextResponse }
> {
  const mine = await getWorkingCompany();
  if (!mine) return { response: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  const company = mine.company;
  if (!company || (!companyCanEdit(company.status) && !mine.support) || (company.role !== 'administrador' && company.role !== 'gestor')) {
    return { response: NextResponse.json({ error: 'Esto es para administradores y gestores de la empresa.' }, { status: 403 }) };
  }
  return { working: { user: mine.user, company, support: mine.support } };
}

// Proyectos de una empresa (service role), por nombre. Tira el error de la base.
export const companyProjects = cache(async (companyId: string): Promise<{ id: string; name: string; slug: string; published: boolean }[]> => {
  const { data, error } = await createAdminClient()
    .from('projects')
    .select('id, name, slug, published')
    .eq('company_id', companyId)
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((p) => ({
    id: p.id as string,
    name: p.name as string,
    slug: p.slug as string,
    published: p.published !== false,
  }));
});

// Consultas sin contactar de la empresa (etapa 'nuevo', de cualquier fecha):
// el mismo número que "Sin contactar" del Tablero. Cualquier error cuenta 0.
export async function countUncontactedLeads(companyId: string): Promise<number> {
  try {
    const projects = await companyProjects(companyId);
    if (projects.length === 0) return 0;
    const { count, error } = await createAdminClient()
      .from('leads')
      .select('id', { count: 'exact', head: true })
      .in('project_id', projects.map((p) => p.id))
      .eq('status', 'nuevo')
      .is('discarded_at', null);
    if (error) throw error;
    return count ?? 0;
  } catch (error) {
    console.error('[countUncontactedLeads] no se pudo contar las consultas sin contactar:', error);
    return 0;
  }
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
  if (message.includes('PRUEBA_VENCIDA')) {
    return NextResponse.json({ error: 'Tu prueba venció. Escribinos para seguir.' }, { status: 403 });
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

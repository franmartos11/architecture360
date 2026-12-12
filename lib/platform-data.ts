import 'server-only';
import { emailsOfUsers, getSupportSession } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { buildPlatformOverview, OVERVIEW_DAYS } from '@/lib/platform-overview';
import { posiblesRepetidas, puntoDeProyecto } from '@/lib/platform-duplicates';
import { monthRange, summarizeAiUsage, type AiUsageRow } from '@/lib/platform-ai-usage';
import type { User } from '@supabase/supabase-js';

// Lo que muestran las pantallas de Plataforma. Lo comparten las rutas
// /api/admin/plataforma/* (que los piden desde el cliente) y las páginas (servidor).
// Quien llama ya comprobó que es admin de la plataforma. Cada función devuelve
// exactamente el JSON de su ruta y tira el error de la base.
// Cuenta ocurrencias de company_id (pocas empresas: se cuenta en memoria, sin una consulta por empresa).
function countByCompany(rows: { company_id: unknown }[] | null): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of rows ?? []) {
    if (typeof r.company_id !== 'string') continue;
    counts.set(r.company_id, (counts.get(r.company_id) ?? 0) + 1);
  }
  return counts;
}

/** Todas las empresas (pendientes primero) con sus proyectos, y el resumen de los últimos 30 días. */
export async function loadPlatformEmpresas() {
  const admin = createAdminClient();
  const { data: companies, error } = await admin
    .from('companies')
    .select('id, name, status, max_projects, requested_by, request_note, approved_at, created_at, trial_ends_at, verified_phone')
    .order('created_at', { ascending: false });
  if (error) throw error;

  const since = new Date(Date.now() - OVERVIEW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = new Date().toISOString();
  const requesterIds = [...new Set((companies ?? []).map((c) => c.requested_by).filter((id): id is string => typeof id === 'string'))];
  // Todo lo que sigue depende a lo sumo de las empresas: una sola tanda en paralelo.
  // Sin .in(ids): se trae lo de toda la plataforma y el resumen descarta lo que no es de un proyecto con empresa.
  const [projects, leads, uncontacted, upcomingVisits, membersRes, invitationsRes, quotaRes, profilesRes, emails, notesRes] = await Promise.all([
    fetchAll<{ id: string; name: string; slug: string; published: boolean | null; company_id: string; latitude: number | string | null; longitude: number | string | null }>((from, to) =>
      admin.from('projects').select('id, name, slug, published, company_id, latitude, longitude').not('company_id', 'is', null).order('id').range(from, to),
    ),
    fetchAll<{ project_id: string }>((from, to) =>
      admin.from('leads').select('project_id').is('discarded_at', null).gte('created_at', since).order('id').range(from, to),
    ),
    fetchAll<{ project_id: string }>((from, to) =>
      admin.from('leads').select('project_id').is('discarded_at', null).eq('status', 'nuevo').order('id').range(from, to),
    ),
    fetchAll<{ project_id: string }>((from, to) =>
      admin.from('wa_visitas').select('project_id').in('estado', ['agendada', 'confirmada']).gte('fin', nowIso).order('id').range(from, to),
    ),
    admin.from('company_members').select('company_id'),
    admin
      .from('company_invitations')
      .select('id, company_id, email, role, created_at')
      .eq('status', 'pending')
      .order('created_at', { ascending: true }),
    admin
      .from('company_quota_requests')
      .select('id, company_id, requested_max, note, tipo, created_at')
      .eq('status', 'pending'),
    requesterIds.length > 0
      ? admin.from('profiles').select('id, display_name').in('id', requesterIds)
      : Promise.resolve({ data: [] as { id: unknown; display_name: unknown }[], error: null }),
    emailsOfUsers(requesterIds),
    admin
      .from('company_admin_notes')
      .select('company_id, contact_name, contact_email, contact_phone, notes, updated_at'),
  ]);
  // Mismo orden de errores que cuando iban de a uno.
  for (const r of [membersRes, invitationsRes, quotaRes, profilesRes, notesRes]) if (r.error) throw r.error;
  const members = membersRes.data;
  const invitations = invitationsRes.data;
  const quotaRows = quotaRes.data;
  const noteRows = notesRes.data;

  // Hay a lo sumo un pedido pendiente por empresa (índice único parcial).
  const quotaByCompany = new Map(
    (quotaRows ?? []).map((q) => [
      q.company_id as string,
      { id: q.id as string, requestedMax: q.requested_max as number, tipo: q.tipo === 'pasar_a_cliente' ? 'pasar_a_cliente' : 'cupo', note: (q.note as string | null) ?? null, createdAt: q.created_at as string },
    ]),
  );
  const memberCounts = countByCompany(members);

  const names = new Map<string, string | null>();
  for (const p of profilesRes.data ?? []) names.set(p.id as string, (p.display_name as string | null) || null);
  const notesByCompany = new Map(
    (noteRows ?? []).map((n) => [
      n.company_id as string,
      {
        contactName: (n.contact_name as string | null) ?? '',
        contactEmail: (n.contact_email as string | null) ?? '',
        contactPhone: (n.contact_phone as string | null) ?? '',
        notes: (n.notes as string | null) ?? '',
        updatedAt: n.updated_at as string,
      },
    ]),
  );

  const overview = buildPlatformOverview({
    companies: (companies ?? []).map((c) => ({ id: c.id as string, name: c.name as string, status: c.status as string, maxProjects: c.max_projects as number, trialEndsAt: (c.trial_ends_at as string | null) ?? null })),
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      published: p.published !== false,
      companyId: p.company_id,
    })),
    leads,
    uncontacted,
    upcomingVisits,
  });

  // Posibles repetidas: se compara entre todas las empresas, pero solo se marcan las pruebas.
  // El mail es el de quien pidió el alta (el administrador de una prueba).
  // La ubicación se compara por el pin del mapa (coordenadas), no por la etiqueta de ciudad.
  const pointsByCompany = new Map<string, string[]>();
  for (const p of projects) {
    const punto = puntoDeProyecto(p.latitude, p.longitude);
    if (!punto) continue;
    pointsByCompany.set(p.company_id, [...(pointsByCompany.get(p.company_id) ?? []), punto]);
  }
  const repetidas = posiblesRepetidas(
    (companies ?? []).map((c) => ({
      id: c.id as string,
      name: c.name as string,
      adminEmail: c.requested_by ? (emails.get(c.requested_by as string) ?? null) : null,
      projectPoints: pointsByCompany.get(c.id as string) ?? [],
    })),
  );
  const nameById = new Map((companies ?? []).map((c) => [c.id as string, c.name as string]));

  const list = (companies ?? []).map((c) => ({
    id: c.id as string,
    name: c.name as string,
    status: c.status as string,
    maxProjects: c.max_projects as number,
    projectCount: overview.projectsByCompany[c.id as string]?.length ?? 0,
    memberCount: memberCounts.get(c.id as string) ?? 0,
    requestedBy: c.requested_by
      ? { email: emails.get(c.requested_by as string) ?? null, displayName: names.get(c.requested_by as string) ?? null }
      : null,
    requestNote: (c.request_note as string | null) ?? null,
    createdAt: c.created_at as string,
    approvedAt: (c.approved_at as string | null) ?? null,
    invitations: (invitations ?? [])
      .filter((i) => i.company_id === c.id)
      .map((i) => ({ id: i.id as string, email: i.email as string, role: i.role as string, createdAt: i.created_at as string })),
    projects: overview.projectsByCompany[c.id as string] ?? [],
    quotaRequest: quotaByCompany.get(c.id as string) ?? null,
    adminNotes: notesByCompany.get(c.id as string) ?? null,
    trialEndsAt: (c.trial_ends_at as string | null) ?? null,
    verifiedPhone: (c.verified_phone as string | null) ?? null,
    posibleRepetida:
      c.status === 'trial'
        ? (repetidas.get(c.id as string) ?? []).map((r) => ({ ...r, otraName: nameById.get(r.otraId) ?? '' }))
        : [],
  }));

  // Pendientes primero; dentro de cada grupo, por fecha descendente.
  list.sort((a, b) => {
    const pa = a.status === 'pending' ? 0 : 1;
    const pb = b.status === 'pending' ? 0 : 1;
    return pa - pb || b.createdAt.localeCompare(a.createdAt);
  });

  const { totals, atLimit, quiet } = overview;
  const quotaRequests = list
    .filter((c) => c.quotaRequest)
    .map((c) => ({ companyId: c.id, companyName: c.name, requestedMax: c.quotaRequest!.requestedMax }));
  return { companies: list, summary: { days: OVERVIEW_DAYS, totals, atLimit, quiet, quotaRequests } };
}

const PER_PAGE = 1000;

// Todas las cuentas de Atrium con su nombre y empresa (panel global).
/** Todas las cuentas con su nombre y empresa. */
export async function loadPlatformPersonas() {
  const admin = createAdminClient();

  const listAllUsers = async () => {
    const users: { id: string; email?: string; created_at: string; last_sign_in_at?: string | null }[] = [];
    for (let page = 1; ; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PER_PAGE });
      if (error) throw error;
      users.push(...data.users);
      if (data.users.length < PER_PAGE) return users;
    }
  };

  // Ninguna depende de otra: en paralelo.
  const [users, profilesRes, membersRes, companiesRes] = await Promise.all([
    listAllUsers(),
    admin.from('profiles').select('id, display_name'),
    admin.from('company_members').select('user_id, role, company_id'),
    admin.from('companies').select('id, name'),
  ]);
  if (profilesRes.error) throw profilesRes.error;
  if (membersRes.error) throw membersRes.error;
  if (companiesRes.error) throw companiesRes.error;
  const profiles = profilesRes.data;
  const members = membersRes.data;
  const companies = companiesRes.data;

  const nameById = new Map((profiles ?? []).map((p) => [p.id as string, (p.display_name as string | null) || null]));
  const companyName = new Map((companies ?? []).map((c) => [c.id as string, c.name as string]));
  const memberByUser = new Map((members ?? []).map((m) => [m.user_id as string, m]));

  const people = users.map((u) => {
    const m = memberByUser.get(u.id);
    const name = m ? companyName.get(m.company_id as string) : undefined;
    return {
      id: u.id,
      email: u.email ?? null,
      displayName: nameById.get(u.id) ?? null,
      createdAt: u.created_at,
      lastSignInAt: u.last_sign_in_at ?? null,
      company: m && name !== undefined ? { id: m.company_id as string, name, role: m.role as string } : null,
    };
  });

  return { people };
}

/** Conflictos que dejó la migración a empresas. */
export async function loadPlatformConflictos() {
  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from('company_migration_conflicts')
    .select('user_id, project_id, company_id, previous_role, created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  const conflicts = rows ?? [];

  const projectIds = [...new Set(conflicts.map((c) => c.project_id).filter((v): v is string => typeof v === 'string'))];
  const companyIds = [...new Set(conflicts.map((c) => c.company_id).filter((v): v is string => typeof v === 'string'))];
  const userIds = [...new Set(conflicts.map((c) => c.user_id as string))];

  // Los tres dependen solo de los conflictos: en paralelo.
  const none = Promise.resolve({ data: [] as { id: unknown; name: unknown }[], error: null });
  const [projectsRes, companiesRes, emails] = await Promise.all([
    projectIds.length > 0 ? admin.from('projects').select('id, name').in('id', projectIds) : none,
    companyIds.length > 0 ? admin.from('companies').select('id, name').in('id', companyIds) : none,
    emailsOfUsers(userIds),
  ]);
  if (projectsRes.error) throw projectsRes.error;
  if (companiesRes.error) throw companiesRes.error;
  const projectNames = new Map<string, string>();
  for (const p of projectsRes.data ?? []) projectNames.set(p.id as string, p.name as string);
  const companyNames = new Map<string, string>();
  for (const c of companiesRes.data ?? []) companyNames.set(c.id as string, c.name as string);

  return {
    conflicts: conflicts.map((c) => ({
      userId: c.user_id as string,
      email: emails.get(c.user_id as string) ?? null,
      projectId: (c.project_id as string | null) ?? null,
      projectName: projectNames.get(c.project_id as string) ?? null,
      companyId: (c.company_id as string | null) ?? null,
      companyName: companyNames.get(c.company_id as string) ?? null,
      previousRole: (c.previous_role as string | null) ?? null,
      createdAt: c.created_at as string,
    })),
  };
}

const LOG_LIMIT = 50;
type CompanyName = { name: string };

/** Columna que todavía no existe en la base (Postgres 42703 / PostgREST). */
export function isMissingColumn(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === '42703' || /column .* does not exist|could not find the .* column/i.test(e?.message ?? '');
}

/** Modo soporte: la sesión abierta del admin global y el registro de sesiones. */
export async function loadPlatformSoporte(user: Pick<User, 'id' | 'email'>) {
  const admin = createAdminClient();
  const selectLog = (columns: string) =>
    admin.from('platform_support_sessions').select(columns).order('started_at', { ascending: false }).limit(LOG_LIMIT);
  let { data, error } = await selectLog('id, company_id, started_at, expires_at, ended_at, reason, company:companies(name)');
  // Antes de correr el SQL de `reason` el registro sigue andando, sin motivos.
  if (error && isMissingColumn(error)) ({ data, error } = await selectLog('id, company_id, started_at, expires_at, ended_at, company:companies(name)'));
  if (error) throw error;

  const log = ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => {
    const company = r.company as CompanyName | CompanyName[] | null;
    return {
      id: r.id as string,
      companyId: r.company_id as string,
      companyName: (Array.isArray(company) ? company[0]?.name : company?.name) ?? null,
      startedAt: r.started_at as string,
      expiresAt: r.expires_at as string,
      endedAt: (r.ended_at as string | null) ?? null,
      reason: (r.reason as string | null) ?? null,
    };
  });
  return { active: await getSupportSession(user), log };
}

/** Gasto de IA del mes ('YYYY-MM') por empresa; null si el mes no es válido. */
export async function loadPlatformUsoIa(month: string) {
  const range = monthRange(month);
  if (!range) return null;

  const admin = createAdminClient();
  const [rows, projects, companies] = await Promise.all([
    fetchAll<AiUsageRow>((from, to) =>
      admin
        .from('wa_uso_ia')
        .select('project_id, origen, modelo, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens')
        .gte('created_at', range.start)
        .lt('created_at', range.end)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAll<{ id: string; name: string; company_id: string | null }>((from, to) =>
      admin.from('projects').select('id, name, company_id').order('id', { ascending: true }).range(from, to),
    ),
    fetchAll<{ id: string; name: string }>((from, to) =>
      admin.from('companies').select('id, name').order('id', { ascending: true }).range(from, to),
    ),
  ]);

  const summary = summarizeAiUsage({
    rows,
    projects: projects.flatMap((p) => (p.company_id ? [{ id: p.id, name: p.name, companyId: p.company_id }] : [])),
    companies,
  });
  return { month, ...summary };
}

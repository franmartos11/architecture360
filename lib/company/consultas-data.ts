import 'server-only';
import { z } from 'zod';
import { companyProjects, type MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { LEAD_STAGES, type LeadStage } from '@/lib/company-dashboard';
import { escapeForOrIlike } from '@/lib/postgrest-search';
import { CompanyDataError } from '@/lib/company/data-error';

const LIMIT = 300;
const COLUMNS = 'id, project_id, name, email, phone, unit_id, unit_name, source, status, created_at, assigned_to, next_step, next_step_at, discarded_at';
export const isUuid = (v: string) => z.uuid().safeParse(v).success;

export interface CompanyLead {
  id: string;
  projectId: string;
  projectName: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  unitId: string | null;
  unitName: string | null;
  source: string | null;
  status: string;
  createdAt: string;
  assignedTo: string | null;
  nextStep: string | null;
  nextStepAt: string | null;
  /** Fecha en que se descartó; null si está activa. */
  discardedAt: string | null;
}

export type ConsultasCounts = Record<'all' | 'descartadas' | LeadStage, number>;
export interface ConsultasData {
  leads: CompanyLead[];
  counts: ConsultasCounts;
  truncated: boolean;
  projects: { id: string; name: string }[];
}

export type ConsultasParams = URLSearchParams | Record<string, string | undefined | null>;

// Fila de leads → la consulta que ve el panel.
const toLead = (l: Record<string, unknown>, nameOf: Map<string, string>): CompanyLead => ({
  id: l.id as string,
  projectId: l.project_id as string,
  projectName: nameOf.get(l.project_id as string) ?? '',
  name: (l.name as string | null) ?? null,
  email: (l.email as string | null) ?? null,
  phone: (l.phone as string | null) ?? null,
  unitId: (l.unit_id as string | null) ?? null,
  unitName: (l.unit_name as string | null) ?? null,
  source: (l.source as string | null) ?? null,
  status: (l.status as string | null) ?? 'nuevo',
  createdAt: l.created_at as string,
  assignedTo: (l.assigned_to as string | null) ?? null,
  nextStep: (l.next_step as string | null) ?? null,
  nextStepAt: (l.next_step_at as string | null) ?? null,
  discardedAt: (l.discarded_at as string | null) ?? null,
});

const emptyCounts = (): ConsultasCounts => ({ all: 0, nuevo: 0, contactado: 0, negociacion: 0, cerrado: 0, descartadas: 0 });

/**
 * Una consulta de cualquier proyecto de la empresa, descartada o no (el link
 * directo ?consulta=<id> del panel). 400 si el id está mal formado, 404 si no
 * existe o es de otra empresa.
 */
export async function loadConsulta(company: MyCompany, leadId: string): Promise<CompanyLead> {
  if (!isUuid(leadId)) throw new CompanyDataError('Id inválido.', 400);
  const projects = await companyProjects(company.id);
  if (projects.length === 0) throw new CompanyDataError('Consulta no encontrada.', 404);
  const { data, error } = await createAdminClient()
    .from('leads').select(COLUMNS)
    .eq('id', leadId).in('project_id', projects.map((p) => p.id))
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new CompanyDataError('Consulta no encontrada.', 404);
  return toLead(data as Record<string, unknown>, new Map(projects.map((p) => [p.id, p.name])));
}

/**
 * Bandeja de consultas de todos los proyectos de `company` (en modo soporte, la
 * atendida): lo que responde GET /api/admin/empresa/consultas, que también usa
 * la página para llegar con los datos. Las descartadas no se listan ni se
 * cuentan, salvo con status=descartadas. project=<id>&status=<etapa>&q=<texto>
 * &responsable=<userId>|sin (sin = sin asignar; el userId tiene que ser
 * administrador o gestor de la empresa). Hasta 300. Más viejas primero;
 * orden=recientes las invierte. id=<uuid>: solo esa consulta ({ lead }).
 * Un pedido inválido tira CompanyDataError (400/404) con el mensaje de la ruta.
 */
export async function loadConsultas(company: MyCompany, input: ConsultasParams): Promise<ConsultasData | { lead: CompanyLead }> {
  const get = (k: string): string | null => (input instanceof URLSearchParams ? input.get(k) : input[k] ?? null);
  const projectId = get('project') || null;
  const status = get('status') || null;
  const recientes = get('orden') === 'recientes';
  const q = escapeForOrIlike(get('q') ?? '');
  const responsable = get('responsable') || null;
  const leadId = get('id');
  if (leadId !== null && !isUuid(leadId)) throw new CompanyDataError('Id inválido.', 400);
  if (responsable && responsable !== 'sin' && !isUuid(responsable)) throw new CompanyDataError('Responsable inválido.', 400);
  // status=descartadas: la pestaña de descartadas (ignora la etapa).
  const onlyDiscarded = status === 'descartadas';
  if (status && !onlyDiscarded && !(LEAD_STAGES as readonly string[]).includes(status)) {
    throw new CompanyDataError('Etapa inválida.', 400);
  }

  // Una sola consulta (link directo): de cualquier proyecto de la empresa, descartada o no.
  if (leadId !== null) return { lead: await loadConsulta(company, leadId) };

  const companyId = company.id;
  const projects = await companyProjects(companyId);
  if (projectId && !projects.some((p) => p.id === projectId)) throw new CompanyDataError('Proyecto no encontrado.', 404);
  const projectsOut = projects.map((p) => ({ id: p.id, name: p.name }));
  if (projects.length === 0) return { leads: [], counts: emptyCounts(), truncated: false, projects: projectsOut };

  const ids = projectId ? [projectId] : projects.map((p) => p.id);
  const nameOf = new Map(projects.map((p) => [p.id, p.name]));
  const orFilter = q ? `name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%` : null;

  // Service role, siempre acotado a los proyectos de la empresa de quien pide.
  const admin = createAdminClient();

  // Responsable: administrador o gestor de esta empresa (como al asignarlo).
  if (responsable && responsable !== 'sin') {
    const { data, error } = await admin
      .from('company_members').select('user_id')
      .eq('company_id', companyId).eq('user_id', responsable).in('role', ['administrador', 'gestor'])
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new CompanyDataError('Ese responsable no es administrador ni gestor de la empresa.', 400);
  }
  const byResponsable = <T extends { is: (c: string, v: null) => T; eq: (c: string, v: string) => T }>(query: T): T =>
    !responsable ? query : responsable === 'sin' ? query.is('assigned_to', null) : query.eq('assigned_to', responsable);

  let list = admin
    .from('leads')
    .select(COLUMNS)
    .in('project_id', ids);
  list = onlyDiscarded ? list.not('discarded_at', 'is', null) : list.is('discarded_at', null);
  if (status && !onlyDiscarded) list = list.eq('status', status);
  if (orFilter) list = list.or(orFilter);
  list = byResponsable(list);
  // Una de más para saber si se cortó.
  const listPromise = list.order('created_at', { ascending: false }).limit(LIMIT + 1);

  // Conteos: respetan proyecto, responsable y búsqueda, no la etapa; head counts, sin traer filas.
  const count = (stage: LeadStage | 'descartadas' | null) => {
    let c = admin.from('leads').select('id', { count: 'exact', head: true }).in('project_id', ids);
    c = stage === 'descartadas' ? c.not('discarded_at', 'is', null) : c.is('discarded_at', null);
    if (stage && stage !== 'descartadas') c = c.eq('status', stage);
    if (orFilter) c = c.or(orFilter);
    return byResponsable(c);
  };
  const [listRes, ...countRes] = await Promise.all([listPromise, count(null), ...LEAD_STAGES.map((s) => count(s)), count('descartadas')]);
  for (const r of [listRes, ...countRes]) if (r.error) throw r.error;

  const rows = listRes.data ?? [];
  const counts = emptyCounts();
  counts.all = countRes[0].count ?? 0;
  LEAD_STAGES.forEach((s, i) => { counts[s] = countRes[i + 1].count ?? 0; });
  counts.descartadas = countRes[LEAD_STAGES.length + 1].count ?? 0;

  // Siempre se trae la ventana de las más nuevas; el orden por defecto la invierte.
  const window = rows.slice(0, LIMIT);
  if (!recientes) window.reverse();

  return {
    leads: window.map((l) => toLead(l as Record<string, unknown>, nameOf)),
    counts,
    truncated: rows.length > LIMIT,
    projects: projectsOut,
  };
}

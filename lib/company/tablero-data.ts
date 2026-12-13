import 'server-only';
import { companyProjects, type MyCompany } from '@/lib/company/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rangeSince } from '@/lib/analytics/metrics';
import {
  buildCompanyDashboard, countOrigins, leadAgeDays, mergeAttention, weekBounds,
  type CompanyDashboardNumbers, type OrigenCount,
} from '@/lib/company-dashboard';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { leadUnitName } from '@/lib/lead-display';
import { loadEquipo } from '@/lib/company/equipo-data';
import { tiemposDeRespuesta, type FilaRespuesta } from '@/lib/response-times';
import { loadPrimerosPasos } from '@/lib/company/primeros-pasos-data';
import type { PrimerosPasos } from '@/lib/company/primeros-pasos';

const LIST = 8;
const POR_CERRAR = 5;
/** Visitas de "Más adelante" (después de esta semana). */
const LATER = 3;
const DAY = 86_400_000;
/** Hasta cuánto atrás se piden cerrar las visitas: las más viejas ya no se recuerdan. */
const POR_CERRAR_DIAS = 30;
const ATTENTION_COLUMNS = 'id, project_id, name, status, unit_name, source, phone, email, created_at, assigned_to, next_step, next_step_at';
const VISIT_COLUMNS = 'id, project_id, nombre, inicio, fin, estado';
/** El cambio de etapa que cerró una venta (lib/lead-events.ts escribe "Etapa: X → Cerrado"). */
const A_CERRADO = '%→ Cerrado';

export type TableroRange = '7' | '30' | 'all';
export interface TableroVisit { id: string; projectId: string; projectName: string; name: string | null; start: string; end: string; status: string }
export interface TableroData extends CompanyDashboardNumbers {
  range: TableroRange;
  /** Cuándo se armó (ISO): "Visitas de hoy" son las que todavía no terminaron a esta hora. */
  now: string;
  company: { name: string; maxProjects: number; projectCount: number };
  week: { days: string[]; today: string };
  /** Consultas del período por origen (WhatsApp, chat, formulario…). */
  origenes: OrigenCount[];
  attention: {
    id: string; projectId: string; projectName: string; name: string | null;
    /** Etapa: 'nuevo' es sin responder; el resto está por el próximo paso. */
    status: string;
    unitName: string | null; source: string | null;
    phone: string | null; email: string | null; createdAt: string; ageDays: number; assignedTo: string | null;
    /** Nombre de quien la tiene a cargo; null si no tiene responsable. */
    assignedName: string | null;
    nextStep: string | null; nextStepAt: string | null;
  }[];
  /** Proyectos cuyos visitantes no se pudieron leer: el tablero carga igual, con 0 y un aviso. */
  visitorsFailed: string[];
  /** Visitas del último mes que ya terminaron y siguen agendadas o confirmadas (la más reciente primero, hasta 5). */
  porCerrar: TableroVisit[];
  porCerrarTotal: number;
  /** Ventas cerradas dentro del período (pasaron a Cerrado en él, llegaran cuando llegaran). */
  cerradas: number;
  /** El período anterior del mismo largo (null con "Todo"): consultas que llegaron y ventas que se cerraron en él. */
  previo: { leads: number; closed: number } | null;
  /** Con el próximo paso vencido y para hoy (como los filtros de Consultas); las sin responder son totals.uncontacted. */
  pasos: { vencidos: number; paraHoy: number };
  /** Las próximas visitas después de esta semana (hasta 3). */
  later: TableroVisit[];
  /** Las visitas de esta semana: agendadas, confirmadas y realizadas (la grilla cuenta todas). */
  weekVisits: TableroVisit[];
  /** Tiempo de respuesta por persona en el período (lib/response-times.ts), con su nombre. */
  respuesta: { filas: (FilaRespuesta & { name: string })[]; respondidas: number; medianaMs: number | null };
  /** La tarjeta de "Primeros pasos" (solo si se pidió con `primerosPasos` y corresponde); null = no se muestra. */
  primerosPasos: PrimerosPasos | null;
}

/** Lo que depende del período: es lo único que se vuelve a pedir al cambiarlo. */
export type TableroPeriodo = Pick<TableroData, 'range' | 'totals' | 'funnel' | 'projects' | 'origenes' | 'visitorsFailed' | 'cerradas' | 'previo' | 'respuesta'>;

interface UnitRow {
  status: string;
  floors: { buildings: { project_id: string } | { project_id: string }[] | null } | { buildings: { project_id: string } | { project_id: string }[] | null }[] | null;
}
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const unitProject = (u: UnitRow): string | null => one(one(u.floors)?.buildings)?.project_id ?? null;

/** Consultas (no descartadas) que llegaron en [desde, hasta), solo la cuenta; con `status`, solo las de esa etapa. */
function countLeads(admin: ReturnType<typeof createAdminClient>, ids: string[], desde: string, hasta: string) {
  return admin.from('leads').select('id', { count: 'exact', head: true }).in('project_id', ids).is('discarded_at', null).gte('created_at', desde).lt('created_at', hasta);
}

/** Ventas que se cerraron en [desde, hasta): los cambios de etapa a Cerrado, solo la cuenta. */
function countCierres(admin: ReturnType<typeof createAdminClient>, ids: string[], desde: string, hasta: string) {
  return admin.from('lead_events').select('id', { count: 'exact', head: true }).in('project_id', ids).eq('kind', 'etapa').like('body', A_CERRADO).gte('created_at', desde).lt('created_at', hasta);
}

type Opts = {
  range: TableroRange;
  now?: Date;
  /** Pide la tarjeta de "Primeros pasos" (la página; el cambio de rango no la necesita). */
  primerosPasos?: { support: boolean };
};

/**
 * Tablero de la empresa: lo usan la ruta /api/admin/empresa/tablero y la página
 * (servidor). Service role, siempre acotado a los proyectos de la empresa; los
 * visitantes salen con la sesión (la función de métricas exige gestor en adelante).
 * Con `soloPeriodo`, solo lo que depende del período (el cambio de período en la
 * vista): no lee lo de hoy (para hacer, visitas de la semana, por cerrar).
 */
export async function loadTablero(company: MyCompany, opts: Opts & { soloPeriodo?: false }): Promise<TableroData>;
export async function loadTablero(company: MyCompany, opts: Opts & { soloPeriodo: true }): Promise<TableroPeriodo>;
export async function loadTablero(company: MyCompany, opts: Opts & { soloPeriodo?: boolean }): Promise<TableroData | TableroPeriodo> {
  const { range } = opts;
  const solo = !!opts.soloPeriodo;
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const week = weekBounds(now);
  const since = rangeSince(range, now.getTime());
  const admin = createAdminClient();

  const projects = await companyProjects(company.id);
  const pasosPromise = opts.primerosPasos && !solo
    ? loadPrimerosPasos(company, { support: opts.primerosPasos.support, projects: null })
    : Promise.resolve(null);
  const ids = projects.map((p) => p.id);
  const nameOf = new Map(projects.map((p) => [p.id, p.name]));

  const base = {
    company: { name: company.name, maxProjects: company.maxProjects, projectCount: projects.length },
    week: { days: week.days, today: week.today },
    now: nowIso,
  };
  if (ids.length === 0) {
    const periodo: TableroPeriodo = {
      range,
      ...buildCompanyDashboard({ projects, visitorsByProject: new Map(), leadsInRange: [], uncontacted: [], upcomingVisits: [], visitsDone: 0, units: [] }),
      origenes: [],
      visitorsFailed: [],
      cerradas: 0,
      previo: range === 'all' ? null : { leads: 0, closed: 0 },
      respuesta: { filas: [], respondidas: 0, medianaMs: null },
    };
    if (solo) return periodo;
    return {
      ...base,
      ...periodo,
      porCerrar: [],
      porCerrarTotal: 0,
      attention: [],
      pasos: { vencidos: 0, paraHoy: 0 },
      later: [],
      weekVisits: [],
      primerosPasos: await pasosPromise,
    };
  }

  const porCerrarDesde = new Date(now.getTime() - POR_CERRAR_DIAS * DAY).toISOString();
  const prevSince = range === 'all' ? null : new Date(now.getTime() - 2 * Number(range) * DAY).toISOString();
  // Lo de hoy: no se lee si solo se pidió el período.
  const hoy = <T,>(q: () => PromiseLike<T>): PromiseLike<T> | Promise<null> => (solo ? Promise.resolve(null) : q());

  // Visitantes: la función de métricas de cada proyecto, con la sesión (exige gestor en adelante).
  // Si falla la de un proyecto, ese queda en 0 y marcado: el resto del tablero carga igual.
  const supabase = await createClient();
  const visitorsFailed: string[] = [];
  const visitorsPromise = Promise.all(
    ids.map(async (id) => {
      try {
        const { data, error } = await supabase.rpc('site_metrics_summary', { p_project_id: id, p_since: since });
        if (error) throw error;
        return [id, Number((data as { visitors?: unknown } | null)?.visitors) || 0] as const;
      } catch (e) {
        console.error('[tablero] visitantes de', id, e);
        visitorsFailed.push(id);
        return [id, 0] as const;
      }
    }),
  );

  const [
    visitors,
    leadsInRange,
    uncontacted,
    oldestRes,
    overdueRes,
    vencidosRes,
    paraHoyRes,
    upcomingVisits,
    laterRes,
    weekRes,
    visitsDoneRes,
    unitRows,
    etapaEvents,
    porCerrarRes,
    porCerrarCountRes,
    prevLeadsRes,
    prevClosedRes,
    equipo,
  ] = await Promise.all([
    visitorsPromise,
    fetchAll<{ id: string; project_id: string; status: string | null; source: string | null; created_at: string }>((from, to) =>
      admin.from('leads').select('id, project_id, status, source, created_at').in('project_id', ids).is('discarded_at', null).gte('created_at', since).order('created_at').range(from, to),
    ),
    fetchAll<{ project_id: string; assigned_to: string | null }>((from, to) =>
      admin.from('leads').select('project_id, assigned_to').in('project_id', ids).is('discarded_at', null).eq('status', 'nuevo').order('created_at').range(from, to),
    ),
    // Para hacer: las más viejas sin responder…
    hoy(() => admin
      .from('leads')
      .select(ATTENTION_COLUMNS)
      .in('project_id', ids)
      .is('discarded_at', null)
      .eq('status', 'nuevo')
      .order('created_at', { ascending: true })
      .limit(LIST)),
    // …y las que tienen el próximo paso para hoy (hora Argentina) o antes, la más vencida primero.
    hoy(() => admin
      .from('leads')
      .select(ATTENTION_COLUMNS)
      .in('project_id', ids)
      .is('discarded_at', null)
      .lte('next_step_at', week.today)
      .order('next_step_at', { ascending: true })
      .limit(LIST)),
    // Cuántas tienen el paso vencido y cuántas para hoy: los mismos filtros de Consultas (cualquier etapa).
    hoy(() => admin.from('leads').select('id', { count: 'exact', head: true }).in('project_id', ids).is('discarded_at', null).lt('next_step_at', week.today)),
    hoy(() => admin.from('leads').select('id', { count: 'exact', head: true }).in('project_id', ids).is('discarded_at', null).eq('next_step_at', week.today)),
    fetchAll<{ project_id: string }>((from, to) =>
      admin.from('wa_visitas').select('project_id').in('project_id', ids).in('estado', ['agendada', 'confirmada']).gte('fin', nowIso).order('inicio').range(from, to),
    ),
    // Más adelante: las primeras después de esta semana (las de la semana ya están en su lista).
    hoy(() => admin
      .from('wa_visitas')
      .select(VISIT_COLUMNS)
      .in('project_id', ids)
      .in('estado', ['agendada', 'confirmada'])
      .gt('inicio', week.end)
      .order('inicio', { ascending: true })
      .limit(LATER)),
    // La semana: también las realizadas, para que la grilla no pierda una visita al marcarla.
    hoy(() => admin
      .from('wa_visitas')
      .select(VISIT_COLUMNS)
      .in('project_id', ids)
      .in('estado', ['agendada', 'confirmada', 'realizada'])
      .gte('inicio', week.start)
      .lte('inicio', week.end)
      .order('inicio', { ascending: true })),
    admin
      .from('wa_visitas')
      .select('id', { count: 'exact', head: true })
      .in('project_id', ids)
      .eq('estado', 'realizada')
      .gte('inicio', since),
    fetchAll<UnitRow>((from, to) =>
      admin
        .from('units')
        .select('status, floors!inner(buildings!inner(project_id))')
        .in('floors.buildings.project_id', ids)
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: UnitRow[] | null; error: unknown }>,
    ),
    // Cambios de etapa desde el comienzo del período (los de consultas que llegaron antes se descartan al
    // calcular el tiempo de respuesta; los que pasan a Cerrado son las ventas cerradas en el período).
    fetchAll<{ lead_id: string; user_id: string | null; created_at: string; body: string | null }>((from, to) =>
      admin.from('lead_events').select('lead_id, user_id, created_at, body').in('project_id', ids).eq('kind', 'etapa').gte('created_at', since).order('created_at').range(from, to),
    ),
    // Visitas por cerrar: terminaron (fin < ahora) y nadie las marcó como realizadas o "no vino".
    hoy(() => admin
      .from('wa_visitas')
      .select(VISIT_COLUMNS)
      .in('project_id', ids)
      .in('estado', ['agendada', 'confirmada'])
      .lt('fin', nowIso)
      .gte('inicio', porCerrarDesde)
      .order('inicio', { ascending: false })
      .limit(POR_CERRAR)),
    hoy(() => admin
      .from('wa_visitas')
      .select('id', { count: 'exact', head: true })
      .in('project_id', ids)
      .in('estado', ['agendada', 'confirmada'])
      .lt('fin', nowIso)
      .gte('inicio', porCerrarDesde)),
    // Período anterior del mismo largo: cuántas consultas llegaron y cuántas ventas se cerraron en él.
    prevSince ? countLeads(admin, ids, prevSince, since) : Promise.resolve(null),
    prevSince ? countCierres(admin, ids, prevSince, since) : Promise.resolve(null),
    loadEquipo(company),
  ]);
  for (const r of [oldestRes, overdueRes, vencidosRes, paraHoyRes, laterRes, weekRes, visitsDoneRes, porCerrarRes, porCerrarCountRes, prevLeadsRes, prevClosedRes]) if (r?.error) throw r.error;

  // Unidades: cuelgan de floors → buildings → projects. Una sola consulta con join interno
  // (acotada a los proyectos de la empresa), en paralelo con el resto.
  const units = unitRows.flatMap((u) => {
    const projectId = unitProject(u);
    return projectId ? [{ projectId, status: u.status }] : [];
  });

  const numbers = buildCompanyDashboard({
    projects,
    visitorsByProject: new Map(visitors),
    leadsInRange,
    uncontacted,
    upcomingVisits,
    visitsDone: visitsDoneRes.count ?? 0,
    units,
  });

  // Tiempo de respuesta: de todas las del período, y las sin responder de hoy por responsable.
  const tiempos = tiemposDeRespuesta(leadsInRange, etapaEvents, uncontacted);
  const memberName = new Map(equipo.members.map((m) => [m.userId, m.name]));
  const respuesta = {
    ...tiempos,
    filas: tiempos.filas.map((f) => ({ ...f, name: f.userId === null ? 'Sin asignar' : memberName.get(f.userId) ?? 'Alguien que ya no está' })),
  };

  const periodo: TableroPeriodo = {
    range,
    ...numbers,
    origenes: countOrigins(leadsInRange),
    visitorsFailed: ids.filter((id) => visitorsFailed.includes(id)),
    cerradas: etapaEvents.filter((e) => (e.body ?? '').endsWith('→ Cerrado')).length,
    previo: prevLeadsRes && prevClosedRes ? { leads: prevLeadsRes.count ?? 0, closed: prevClosedRes.count ?? 0 } : null,
    respuesta,
  };
  if (solo) return periodo;

  const visitRow = (v: Record<string, unknown>): TableroVisit => ({
    id: v.id as string,
    projectId: v.project_id as string,
    projectName: nameOf.get(v.project_id as string) ?? '',
    name: (v.nombre as string | null) ?? null,
    start: v.inicio as string,
    end: v.fin as string,
    status: v.estado as string,
  });

  return {
    ...base,
    ...periodo,
    porCerrar: (porCerrarRes?.data ?? []).map(visitRow),
    porCerrarTotal: porCerrarCountRes?.count ?? 0,
    attention: mergeAttention(overdueRes?.data ?? [], oldestRes?.data ?? [], LIST).map((l) => ({
      id: l.id as string,
      projectId: l.project_id as string,
      projectName: nameOf.get(l.project_id as string) ?? '',
      name: (l.name as string | null) ?? null,
      status: (l.status as string | null) ?? 'nuevo',
      unitName: leadUnitName(l.unit_name as string | null),
      source: (l.source as string | null) ?? null,
      phone: (l.phone as string | null) ?? null,
      email: (l.email as string | null) ?? null,
      createdAt: l.created_at as string,
      ageDays: leadAgeDays(l.created_at as string, now),
      assignedTo: (l.assigned_to as string | null) ?? null,
      assignedName: l.assigned_to ? memberName.get(l.assigned_to as string) ?? 'Alguien que ya no está' : null,
      nextStep: (l.next_step as string | null) ?? null,
      nextStepAt: (l.next_step_at as string | null) ?? null,
    })),
    pasos: { vencidos: vencidosRes?.count ?? 0, paraHoy: paraHoyRes?.count ?? 0 },
    later: (laterRes?.data ?? []).map(visitRow),
    weekVisits: (weekRes?.data ?? []).map(visitRow),
    primerosPasos: await pasosPromise,
  };
}

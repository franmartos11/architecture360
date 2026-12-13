import 'server-only';
import { z } from 'zod';
import { companyProjects, type MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { LEAD_STAGES, weekBounds, type LeadStage } from '@/lib/company-dashboard';
import { escapeForOrIlike } from '@/lib/postgrest-search';
import { CompanyDataError } from '@/lib/company/data-error';
import { leadChannelLabel } from '@/lib/analytics/channels';
import { leadUnitName } from '@/lib/lead-display';
import { buscarRelacionadas, contarRepetidas } from '@/lib/lead-duplicados';
import { afterCursor, leadCursorOf, parseLeadCursor } from '@/lib/lead-cursor';
import { leadLocale } from '@/lib/lead-locale';
import type { Locale } from '@/lib/i18n/locales';
import type { CalificacionLead } from '@/types';

/** Consultas por página de la bandeja. */
export const PAGE_SIZE = 50;
const COLUMNS = 'id, project_id, name, email, phone, unit_id, unit_name, source, status, created_at, assigned_to, next_step, next_step_at, discarded_at, message, ref, calificacion, wa_conversacion_id, locale';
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
  /** Lo que escribió la persona (formulario, chat); null si nada. */
  message: string | null;
  /** Inmobiliaria o campaña por la que llegó (?ref=): su nombre si está registrada. */
  channel: string | null;
  /** Lo que armó el bot con la conversación (temperatura, presupuesto…). */
  calificacion: CalificacionLead | null;
  /** Charla del bot (WhatsApp o chat del sitio) de la que salió; null si llegó por otro lado. */
  conversationId: string | null;
  /** Idioma del comprador; 'en' se marca en la bandeja y el saludo de WhatsApp va en inglés. */
  locale: Locale;
  /** Cuántas otras consultas hizo la misma persona (mismo teléfono o mail) en la empresa. */
  repetidas?: number;
}

export type ConsultasCounts = Record<'all' | 'descartadas' | LeadStage, number>;
/** Acceso rápido por el próximo paso: con fecha anterior a hoy, o de hoy (hora Argentina). */
export type Paso = 'vencido' | 'hoy';
export const PASOS: readonly Paso[] = ['vencido', 'hoy'];
export interface ConsultasData {
  leads: CompanyLead[];
  counts: ConsultasCounts;
  /** Para pedir la página siguiente (?cursor=); null si no hay más. */
  nextCursor: string | null;
  projects: { id: string; name: string }[];
  /**
   * Cuántas sin responder (etapa nuevo, no descartadas) hay en toda la empresa,
   * sin proyecto, responsable ni búsqueda: el título de la bandeja.
   */
  sinResponder: number;
  /**
   * Cuántas (no descartadas) tienen el próximo paso vencido o para hoy, con
   * proyecto, responsable y búsqueda pero sin etapa ni paso: los accesos rápidos.
   * null si no se pudieron contar (falta company_lead_counts en la base).
   */
  pasos: Record<Paso, number> | null;
  /** Hora del servidor al armar la bandeja: desde ahí se cuentan las que llegan (countNuevas). */
  at?: string;
}

/** Una página siguiente (?cursor=): solo las filas; los conteos ya los tiene la bandeja. */
export type ConsultasPage = Pick<ConsultasData, 'leads' | 'nextCursor'>;

export type ConsultasParams = URLSearchParams | Record<string, string | undefined | null>;

type Channels = Map<string, { slug: string; name: string }[]>;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const calificacionOf = (v: unknown): CalificacionLead | null =>
  v && typeof v === 'object' && typeof (v as { temperatura?: unknown }).temperatura === 'string' ? (v as CalificacionLead) : null;

// Fila de leads → la consulta que ve el panel.
const toLead = (l: Record<string, unknown>, nameOf: Map<string, string>, channels: Channels = new Map()): CompanyLead => ({
  id: l.id as string,
  projectId: l.project_id as string,
  projectName: nameOf.get(l.project_id as string) ?? '',
  name: (l.name as string | null) ?? null,
  email: (l.email as string | null) ?? null,
  phone: (l.phone as string | null) ?? null,
  unitId: (l.unit_id as string | null) ?? null,
  unitName: leadUnitName(l.unit_name as string | null),
  source: (l.source as string | null) ?? null,
  status: (l.status as string | null) ?? 'nuevo',
  createdAt: l.created_at as string,
  assignedTo: (l.assigned_to as string | null) ?? null,
  nextStep: (l.next_step as string | null) ?? null,
  nextStepAt: (l.next_step_at as string | null) ?? null,
  discardedAt: (l.discarded_at as string | null) ?? null,
  message: str(l.message),
  channel: leadChannelLabel(str(l.ref), channels.get(l.project_id as string) ?? []),
  calificacion: calificacionOf(l.calificacion),
  conversationId: str(l.wa_conversacion_id),
  locale: leadLocale(l.locale),
});

// Inmobiliarias y campañas de los proyectos de estas filas, solo si alguna llegó con ?ref=.
// Si falla, el canal se muestra como el ?ref= crudo.
async function channelsFor(rows: Record<string, unknown>[]): Promise<Channels> {
  const ids = [...new Set(rows.filter((r) => str(r.ref)).map((r) => r.project_id as string))];
  const out: Channels = new Map();
  if (ids.length === 0) return out;
  const { data, error } = await createAdminClient().from('project_channels').select('project_id, slug, name').in('project_id', ids);
  if (error) { console.error('[consultas] canales', error); return out; }
  for (const c of data ?? []) {
    const list = out.get(c.project_id as string) ?? [];
    list.push({ slug: c.slug as string, name: c.name as string });
    out.set(c.project_id as string, list);
  }
  return out;
}

function parseCursor(c: string): { at: string; id: string } {
  const parsed = parseLeadCursor(c);
  if (!parsed) throw new CompanyDataError('Cursor inválido.', 400);
  return parsed;
}
const emptyCounts = (): ConsultasCounts => ({ all: 0, nuevo: 0, contactado: 0, negociacion: 0, cerrado: 0, descartadas: 0 });

/**
 * El filtro de la búsqueda para .or(): nombre, mail o teléfono que contienen el
 * texto. Si lo escrito es un teléfono (solo dígitos, espacios, +, -, paréntesis
 * o puntos, y al menos 7 dígitos), también por los últimos 6 dígitos
 * (phone_tail, como compara lib/lead-duplicados): así "0351 15 555-0101"
 * encuentra "+5493515550101". null sin búsqueda.
 */
export function searchFilter(raw: string): string | null {
  const { q, tail } = searchTerms(raw);
  if (!q) return null;
  const parts = [`name.ilike.%${q}%`, `email.ilike.%${q}%`, `phone.ilike.%${q}%`];
  if (tail) parts.push(`phone_tail.eq.${tail}`);
  return parts.join(',');
}

/** Lo mismo, en partes (para company_lead_counts): el texto ya escapado para ILIKE y los últimos 6 dígitos si es un teléfono. */
function searchTerms(raw: string): { q: string | null; tail: string | null } {
  const q = escapeForOrIlike(raw);
  if (!q) return { q: null, tail: null };
  const digits = /^[\d\s+().-]+$/.test(raw.trim()) ? raw.replace(/\D/g, '') : '';
  return { q, tail: digits.length >= 7 ? digits.slice(-6) : null };
}

/** La función no está en la base (falta correr schema.sql). */
const sinFuncion = (code?: string) => code === 'PGRST202' || code === '42883';

interface CountsRow {
  total: number | string | null; nuevo: number | string | null; contactado: number | string | null;
  negociacion: number | string | null; cerrado: number | string | null; descartadas: number | string | null;
  vencidos: number | string | null; para_hoy: number | string | null; sin_responder: number | string | null;
}

/**
 * Cuántas consultas (no descartadas) llegaron después de `desde` (la hora `at`
 * de la bandeja) en los proyectos de la empresa, o solo en `projectId`: el
 * aviso "N consultas nuevas" de la bandeja. 400 si la fecha no es válida.
 */
export async function countNuevas(company: MyCompany, desde: string, projectId: string | null): Promise<number> {
  const t = Date.parse(desde);
  if (!Number.isFinite(t)) throw new CompanyDataError('Fecha inválida.', 400);
  const projects = await companyProjects(company.id);
  const ids = projectId ? projects.filter((p) => p.id === projectId).map((p) => p.id) : projects.map((p) => p.id);
  if (ids.length === 0) return 0;
  const { count, error } = await createAdminClient()
    .from('leads').select('id', { count: 'exact', head: true })
    .in('project_id', ids).is('discarded_at', null).gt('created_at', new Date(t).toISOString());
  if (error) throw error;
  return count ?? 0;
}

// Cuántas otras consultas tiene cada una (misma persona, cualquier proyecto de la empresa).
async function conRepetidas(leads: CompanyLead[], projectIds: string[]): Promise<CompanyLead[]> {
  const rep = await contarRepetidas(createAdminClient(), projectIds, leads);
  return leads.map((l) => (rep[l.id] ? { ...l, repetidas: rep[l.id] } : l));
}

/**
 * Las otras consultas de la misma persona que `leadId` (mismo teléfono o mail)
 * en cualquier proyecto de la empresa, descartadas incluidas, de la más nueva a
 * la más vieja. 400 si el id está mal formado, 404 si no es de la empresa.
 */
export async function loadRelacionadas(company: MyCompany, leadId: string): Promise<CompanyLead[]> {
  if (!isUuid(leadId)) throw new CompanyDataError('Id inválido.', 400);
  const projects = await companyProjects(company.id);
  const ids = projects.map((p) => p.id);
  if (ids.length === 0) throw new CompanyDataError('Consulta no encontrada.', 404);
  const admin = createAdminClient();
  const { data, error } = await admin.from('leads').select('id, phone, email').eq('id', leadId).in('project_id', ids).maybeSingle();
  if (error) throw error;
  if (!data) throw new CompanyDataError('Consulta no encontrada.', 404);
  const lead = data as { id: string; phone: string | null; email: string | null };
  type Fila = Record<string, unknown> & { id: string; phone: string | null; email: string | null; created_at: string };
  const rows = (await buscarRelacionadas<Fila>(admin, ids, [lead], COLUMNS)).get(lead.id) ?? [];
  const nameOf = new Map(projects.map((p) => [p.id, p.name]));
  const channels = await channelsFor(rows);
  return rows.map((row) => toLead(row, nameOf, channels));
}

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
  const row = data as Record<string, unknown>;
  const [lead] = await conRepetidas([toLead(row, new Map(projects.map((p) => [p.id, p.name])), await channelsFor([row]))], projects.map((p) => p.id));
  return lead;
}

/**
 * Bandeja de consultas de todos los proyectos de `company` (en modo soporte, la
 * atendida): lo que responde GET /api/admin/empresa/consultas, que también usa
 * la página para llegar con los datos. Las descartadas no se listan ni se
 * cuentan, salvo con status=descartadas. project=<id>&status=<etapa>&q=<texto>
 * &responsable=<userId>|sin (sin = sin asignar; el userId tiene que ser
 * administrador o gestor de la empresa)&paso=vencido|hoy (próximo paso antes
 * de hoy, o de hoy). De a PAGE_SIZE: orden=viejas|recientes;
 * sin orden, las sin responder (status=nuevo) más viejas primero y el resto más
 * recientes primero. cursor=<nextCursor> trae la página siguiente, sin conteos
 * ({ leads, nextCursor }).
 * id=<uuid>: solo esa consulta ({ lead }).
 * Un pedido inválido tira CompanyDataError (400/404) con el mensaje de la ruta.
 */
export async function loadConsultas(company: MyCompany, input: ConsultasParams): Promise<ConsultasData | ConsultasPage | { lead: CompanyLead }> {
  const get = (k: string): string | null => (input instanceof URLSearchParams ? input.get(k) : input[k] ?? null);
  const projectId = get('project') || null;
  const status = get('status') || null;
  const orden = get('orden');
  const orFilter = searchFilter(get('q') ?? '');
  const terms = searchTerms(get('q') ?? '');
  const responsable = get('responsable') || null;
  const paso = (get('paso') || null) as Paso | null;
  const leadId = get('id');
  const cursor = get('cursor') ? parseCursor(get('cursor') as string) : null;
  if (leadId !== null && !isUuid(leadId)) throw new CompanyDataError('Id inválido.', 400);
  if (responsable && responsable !== 'sin' && !isUuid(responsable)) throw new CompanyDataError('Responsable inválido.', 400);
  if (paso && !PASOS.includes(paso)) throw new CompanyDataError('Paso inválido.', 400);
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
  const at = new Date().toISOString();
  if (projects.length === 0) return cursor ? { leads: [], nextCursor: null } : { leads: [], counts: emptyCounts(), nextCursor: null, projects: projectsOut, sinResponder: 0, pasos: { vencido: 0, hoy: 0 }, at };

  const ids = projectId ? [projectId] : projects.map((p) => p.id);
  const nameOf = new Map(projects.map((p) => [p.id, p.name]));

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
  // Próximo paso vencido (antes de hoy) o para hoy, en hora Argentina; sin fecha no entra.
  const today = weekBounds(new Date()).today;
  const byPaso = <T extends { lt: (c: string, v: string) => T; eq: (c: string, v: string) => T }>(query: T): T =>
    paso === 'vencido' ? query.lt('next_step_at', today) : paso === 'hoy' ? query.eq('next_step_at', today) : query;

  let list = admin
    .from('leads')
    .select(COLUMNS)
    .in('project_id', ids);
  list = onlyDiscarded ? list.not('discarded_at', 'is', null) : list.is('discarded_at', null);
  if (status && !onlyDiscarded) list = list.eq('status', status);
  if (orFilter) list = list.or(orFilter);
  list = byPaso(byResponsable(list));
  // Paginado por cursor (fecha + id, por si dos llegan en el mismo instante): una consulta
  // que cambia de etapa o se descarta mientras se pagina no corre a las demás.
  // Sin orden elegido: las sin responder, la más vieja primero (es la cola, la que más
  // espera va arriba); el resto, la más reciente primero (si no, arriba quedan las de hace meses).
  const asc = orden === 'viejas' ? true : orden === 'recientes' ? false : status === 'nuevo';
  if (cursor) list = list.or(afterCursor(cursor, asc));
  // Una de más para saber si hay otra página.
  const listPromise = list.order('created_at', { ascending: asc }).order('id', { ascending: asc }).limit(PAGE_SIZE + 1);

  // Conteos de las pestañas, el título y los accesos rápidos: una sola lectura con
  // company_lead_counts; si la base todavía no la tiene, o falla, head counts (sin los pasos).
  type Conteos = { counts: ConsultasCounts; sinResponder: number; pasos: Record<Paso, number> | null };
  const allIds = projects.map((p) => p.id);
  const filtered = !!(projectId || responsable || orFilter || paso);
  const headCounts = async (): Promise<Conteos> => {
    // Respetan proyecto, responsable, búsqueda y paso, no la etapa; sin traer filas.
    const count = (stage: LeadStage | 'descartadas' | null) => {
      let c = admin.from('leads').select('id', { count: 'exact', head: true }).in('project_id', ids);
      c = stage === 'descartadas' ? c.not('discarded_at', 'is', null) : c.is('discarded_at', null);
      if (stage && stage !== 'descartadas') c = c.eq('status', stage);
      if (orFilter) c = c.or(orFilter);
      return byPaso(byResponsable(c));
    };
    // Sin responder de toda la empresa (el título): si hay algún filtro, un conteo aparte; si no, es el de la pestaña.
    const sinResponderCount = () => admin.from('leads').select('id', { count: 'exact', head: true })
      .in('project_id', allIds).is('discarded_at', null).eq('status', 'nuevo');
    const res = await Promise.all([count(null), ...LEAD_STAGES.map((s) => count(s)), count('descartadas'), ...(filtered ? [sinResponderCount()] : [])]);
    for (const r of res) if (r.error) throw r.error;
    const counts = emptyCounts();
    counts.all = res[0].count ?? 0;
    LEAD_STAGES.forEach((s, i) => { counts[s] = res[i + 1].count ?? 0; });
    counts.descartadas = res[LEAD_STAGES.length + 1].count ?? 0;
    return { counts, sinResponder: filtered ? res[LEAD_STAGES.length + 2].count ?? 0 : counts.nuevo, pasos: null };
  };
  const loadCounts = async (): Promise<Conteos> => {
    try {
      const { data, error } = await admin.rpc('company_lead_counts', {
        p_project_ids: ids, p_company_project_ids: allIds, p_q: terms.q, p_phone_tail: terms.tail,
        p_responsable: responsable, p_paso: paso, p_today: today,
      });
      const row = (Array.isArray(data) ? data[0] : data) as CountsRow | null;
      if (!error && row) {
        const n = (v: number | string | null) => Number(v) || 0;
        return {
          counts: { all: n(row.total), nuevo: n(row.nuevo), contactado: n(row.contactado), negociacion: n(row.negociacion), cerrado: n(row.cerrado), descartadas: n(row.descartadas) },
          sinResponder: n(row.sin_responder),
          pasos: { vencido: n(row.vencidos), hoy: n(row.para_hoy) },
        };
      }
      if (error && !sinFuncion(error.code)) console.error('[consultas] company_lead_counts', error);
    } catch (e) {
      console.error('[consultas] company_lead_counts', e);
    }
    return headCounts();
  };
  // La página siguiente no vuelve a contar: los conteos ya los tiene la bandeja.
  const [listRes, conteos] = await Promise.all([listPromise, cursor ? Promise.resolve(null) : loadCounts()]);
  if (listRes.error) throw listRes.error;

  const rows = (listRes.data ?? []) as Record<string, unknown>[];
  const page = rows.slice(0, PAGE_SIZE);
  const channels = await channelsFor(page);
  const leads = await conRepetidas(page.map((l) => toLead(l, nameOf, channels)), projects.map((p) => p.id));
  const nextCursor = rows.length > PAGE_SIZE ? leadCursorOf(page[page.length - 1] as { created_at: string; id: string }) : null;
  if (!conteos) return { leads, nextCursor };
  return { leads, ...conteos, nextCursor, projects: projectsOut, at };
}

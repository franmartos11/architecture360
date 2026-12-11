import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { LEAD_COLUMNS } from '@/lib/lead-columns';
import { LEAD_STATUSES } from '@/lib/validate';
import { escapeForOrIlike } from '@/lib/postgrest-search';
import { NO_CHANNEL } from '@/lib/analytics/channels';
import { afterCursor, leadCursorOf, parseLeadCursor } from '@/lib/lead-cursor';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { contarRepetidas } from '@/lib/lead-duplicados';
import type { Lead } from '@/types';

// Tablero de leads de un proyecto (pestaña Tablero de /admin/leads), armado en
// el servidor: cada columna trae sus 50 más recientes y pide más por cursor;
// los números (columnas, chips, cifras de arriba) son conteos de la base. Antes
// se bajaba la lista entera y se contaba en el navegador, lo que con muchos
// leads pesaba y además se cortaba en 1000 (el tope de PostgREST) sin avisar.
// Las descartadas no están en el tablero salvo con el chip "Descartados", que
// muestra solo esas (cada una en la columna de su etapa) para recuperarlas.

export const BOARD_PAGE = 50;
export type BoardStatus = (typeof LEAD_STATUSES)[number];
export const BOARD_STATUSES = LEAD_STATUSES;
export const BOARD_FILTROS = ['todos', 'sin', 'calientes', '7d', 'descartados'] as const;
export type BoardFiltro = (typeof BOARD_FILTROS)[number];

export interface BoardParams {
  /** Nombre, unidad, teléfono o mail. */
  q: string;
  filtro: BoardFiltro;
  /** null = todos; NO_CHANNEL = sin canal; si no, el ref. */
  canal: string | null;
}
export interface BoardColumn { leads: Lead[]; nextCursor: string | null; total: number }
export interface BoardData {
  columns: Record<BoardStatus, BoardColumn>;
  /** Cuántas hay en cada chip, con la búsqueda y el canal elegidos. */
  chips: Record<BoardFiltro, number>;
  /** Las cifras de arriba: del proyecto entero, sin filtros. */
  stats: { total: number; sinContactar: number; masVieja: string | null; calientes: number; conChat: number };
  /** Refs con los que llegaron leads (el filtro de canal suma los que no están registrados). */
  refs: string[];
  /** De las cargadas: cuántas otras consultas tiene la misma persona en el proyecto (solo las que tienen). */
  repetidos: Record<string, number>;
  /** Hora del servidor al armarlo: desde ahí se cuentan las que llegan después (?count=1&since=). */
  at: string;
}

// Error del pedido (400). `motivo` es un texto escrito acá, seguro de mostrar.
export class BoardParamError extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
  }
}

const DAY = 86_400_000;

/** Los parámetros de la URL, validados; uno inválido es un error (400). */
export function boardParams(sp: URLSearchParams): BoardParams {
  const filtro = sp.get('filtro') || 'todos';
  if (!(BOARD_FILTROS as readonly string[]).includes(filtro)) throw new BoardParamError('Filtro inválido.');
  return { q: escapeForOrIlike(sp.get('q') ?? ''), filtro: filtro as BoardFiltro, canal: sp.get('canal') || null };
}

// Cualquier consulta de leads del tablero: del proyecto, no descartada (o solo
// descartadas, con ese chip), con canal, búsqueda y el filtro del chip que se pida.
type Filterable = {
  eq: (c: string, v: string) => Filterable;
  is: (c: string, v: null) => Filterable;
  or: (f: string) => Filterable;
  not: (c: string, op: string, v: null) => Filterable;
  gte: (c: string, v: string) => Filterable;
};
function filtered<T>(query: T, projectId: string, p: BoardParams, chip: BoardFiltro, now: number): T {
  const base = (query as unknown as Filterable).eq('project_id', projectId);
  let q = chip === 'descartados' ? base.not('discarded_at', 'is', null) : base.is('discarded_at', null);
  if (p.canal === NO_CHANNEL) q = q.is('ref', null);
  else if (p.canal) q = q.eq('ref', p.canal);
  if (p.q) q = q.or(['name', 'unit_name', 'phone', 'email'].map((c) => `${c}.ilike.%${p.q}%`).join(','));
  if (chip === 'sin') q = q.eq('status', 'nuevo');
  if (chip === 'calientes') q = q.eq('calificacion->>temperatura', 'caliente');
  if (chip === '7d') q = q.gte('created_at', new Date(now - 7 * DAY).toISOString());
  return q as unknown as T;
}

const count = async (q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> => {
  const { count: n, error } = await q;
  if (error) throw error;
  return n ?? 0;
};

/** Una página de una columna (la primera sin cursor), de la más nueva a la más vieja. */
export async function loadColumnPage(
  sb: SupabaseClient, projectId: string, p: BoardParams, status: BoardStatus, cursor: string | null, now = Date.now(),
): Promise<{ leads: Lead[]; nextCursor: string | null }> {
  const after = cursor ? parseLeadCursor(cursor) : null;
  if (cursor && !after) throw new BoardParamError('Cursor inválido.');
  let q = filtered(sb.from('leads').select(LEAD_COLUMNS), projectId, p, p.filtro, now).eq('status', status);
  if (after) q = q.or(afterCursor(after, false));
  const { data, error } = await q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(BOARD_PAGE + 1);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Lead[];
  const leads = rows.slice(0, BOARD_PAGE);
  return { leads, nextCursor: rows.length > BOARD_PAGE ? leadCursorOf(leads[leads.length - 1]) : null };
}

/** "Cargar más" de una columna: la página y, de esas, cuáles repiten persona. */
export async function loadMoreColumn(
  sb: SupabaseClient, projectId: string, p: BoardParams, status: BoardStatus, cursor: string | null,
): Promise<{ leads: Lead[]; nextCursor: string | null; repetidos: Record<string, number> }> {
  const page = await loadColumnPage(sb, projectId, p, status, cursor);
  return { ...page, repetidos: await contarRepetidas(sb, [projectId], page.leads) };
}

export async function loadBoard(sb: SupabaseClient, projectId: string, p: BoardParams, now = Date.now()): Promise<BoardData> {
  // Con "Sin contactar" las otras columnas quedan vacías: no hace falta pedirlas.
  const statuses = BOARD_STATUSES.filter((s) => p.filtro !== 'sin' || s === 'nuevo');
  const head = () => sb.from('leads').select('id', { count: 'exact', head: true });
  const plain: BoardParams = { q: '', filtro: 'todos', canal: null };

  const [pages, totals, chips, stats, refs] = await Promise.all([
    Promise.all(statuses.map((s) => loadColumnPage(sb, projectId, p, s, null, now))),
    Promise.all(statuses.map((s) => count(filtered(head(), projectId, p, p.filtro, now).eq('status', s)))),
    Promise.all(BOARD_FILTROS.map((f) => count(filtered(head(), projectId, p, f, now)))),
    Promise.all([
      count(filtered(head(), projectId, plain, 'todos', now)),
      count(filtered(head(), projectId, plain, 'sin', now)),
      count(filtered(head(), projectId, plain, 'calientes', now)),
      count(filtered(head(), projectId, plain, 'todos', now).not('wa_conversacion_id', 'is', null)),
      filtered(sb.from('leads').select('created_at'), projectId, plain, 'sin', now).order('created_at', { ascending: true }).limit(1),
    ]),
    // Solo la columna ref, de a 1000 (el tope de PostgREST), para el filtro de canal.
    fetchAll<{ ref: string }>((from, to) =>
      filtered(sb.from('leads').select('ref'), projectId, plain, 'todos', now).not('ref', 'is', null).order('id').range(from, to)),
  ]);

  const [total, sinContactar, calientes, conChat, oldest] = stats;
  if (oldest.error) throw oldest.error;
  const repetidos = await contarRepetidas(sb, [projectId], pages.flatMap((pg) => pg.leads));
  const columns = Object.fromEntries(
    BOARD_STATUSES.map((s) => {
      const i = statuses.indexOf(s);
      return [s, i < 0 ? { leads: [], nextCursor: null, total: 0 } : { ...pages[i], total: totals[i] }];
    }),
  ) as Record<BoardStatus, BoardColumn>;

  return {
    columns,
    chips: Object.fromEntries(BOARD_FILTROS.map((f, i) => [f, chips[i]])) as Record<BoardFiltro, number>,
    stats: { total, sinContactar, calientes, conChat, masVieja: (oldest.data?.[0]?.created_at as string | undefined) ?? null },
    refs: [...new Set(refs.map((r) => r.ref))].sort(),
    repetidos,
    at: new Date(now).toISOString(),
  };
}

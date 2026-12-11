// Agrupa visitas por día en hora de Argentina (no la del servidor, que es UTC):
// una visita a las 23:30 del 10 no puede aparecer como "Mañana".
const DEFAULT_TZ = 'America/Argentina/Buenos_Aires';

export function dayKey(d: Date, timeZone: string): string {
  // en-CA da YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// Mediodía UTC de una clave YYYY-MM-DD, para sumar días sin problemas de zona.
export const shiftKey = (key: string, days: number) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export function groupVisitsByDay<T extends { start: string }>(
  visits: T[],
  now: Date,
  timeZone: string = DEFAULT_TZ,
): { key: string; label: string; visits: T[] }[] {
  const today = dayKey(now, timeZone);
  const tomorrow = shiftKey(today, 1);
  const yesterday = shiftKey(today, -1);
  const long = new Intl.DateTimeFormat('es-AR', { timeZone, weekday: 'long', day: 'numeric', month: 'long' });

  const groups: { key: string; label: string; visits: T[] }[] = [];
  for (const v of visits) {
    const d = new Date(v.start);
    const key = dayKey(d, timeZone);
    let g = groups.find((x) => x.key === key);
    if (!g) {
      const label = key === today ? 'Hoy' : key === tomorrow ? 'Mañana' : key === yesterday ? 'Ayer' : long.format(d).replace(',', '');
      g = { key, label, visits: [] };
      groups.push(g);
    }
    g.visits.push(v);
  }
  return groups;
}

const AR_OFFSET = '-03:00'; // Argentina no tiene horario de verano (igual que weekBounds).
export const MAX_RANGE_DAYS = 42;

/** Lunes (YYYY-MM-DD) de la semana que contiene a `key`. */
export function mondayOf(key: string): string {
  const dow = new Date(`${key}T12:00:00Z`).getUTCDay(); // 0 = domingo
  return shiftKey(key, -((dow + 6) % 7));
}

/** Los 7 días de la semana que arranca en `monday` (lunes a domingo), con etiqueta corta ("lun 8"). */
export function weekDays(monday: string, timeZone: string = DEFAULT_TZ): { date: string; label: string }[] {
  const fmt = new Intl.DateTimeFormat('es-AR', { timeZone, weekday: 'short', day: 'numeric' });
  return Array.from({ length: 7 }, (_, i) => {
    const date = shiftKey(monday, i);
    const parts = fmt.formatToParts(new Date(`${date}T12:00:00Z`));
    const wd = (parts.find((p) => p.type === 'weekday')?.value ?? '').replace('.', '');
    const day = parts.find((p) => p.type === 'day')?.value ?? '';
    return { date, label: `${wd} ${day}` };
  });
}

const isDateKey = (s: string | null): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;

/** Lunes de la semana de ?semana= (YYYY-MM-DD); si falta o es inválida, el de la semana de `today`. */
export function weekOf(semana: string | null | undefined, today: string): string {
  return mondayOf(isDateKey(semana ?? null) ? (semana as string) : today);
}

/**
 * Lo que la agenda de Visitas le pide a /api/admin/empresa/visitas: la semana
 * (desde/hasta, de lunes a domingo) o la lista (when), y el proyecto si hay. Lo
 * arman igual la página (servidor) y la vista, así la vista sabe que ya lo tiene.
 */
export function visitasQuery(v: { vista: 'semana' | 'lista'; monday: string; when: 'proximas' | 'pasadas'; project: string }): URLSearchParams {
  const params = new URLSearchParams();
  if (v.vista === 'semana') { params.set('desde', v.monday); params.set('hasta', shiftKey(v.monday, 6)); } else params.set('when', v.when);
  if (v.project) params.set('project', v.project);
  return params;
}

/** Rango inclusivo de días en hora Argentina -> instantes UTC. null si es inválido (formato, desde > hasta o más de 42 días). */
export function parseDayRange(desde: string | null, hasta: string | null): { from: string; to: string } | null {
  if (!isDateKey(desde) || !isDateKey(hasta) || desde > hasta) return null;
  const span = Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86400000) + 1;
  if (span > MAX_RANGE_DAYS) return null;
  return {
    from: new Date(`${desde}T00:00:00.000${AR_OFFSET}`).toISOString(),
    to: new Date(`${hasta}T23:59:59.999${AR_OFFSET}`).toISOString(),
  };
}

export const GRID_START_HOUR = 9;
export const GRID_END_HOUR = 20; // la última fila es la de las 19:00 y llega hasta las 20:00
export const GRID_ROW_PX = 44;
const MIN_BLOCK_MIN = 45; // alto mínimo de un bloque, para que entre el texto

const minutesOfDay = (iso: string, timeZone: string): number => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return n('hour') * 60 + n('minute');
};

export interface DayBlock<T> {
  visit: T;
  top: number;
  height: number;
  col: number;
  cols: number;
  /** Empieza antes de las 9 o después de las 19: se pega a la primera/última fila en vez de ocultarse. */
  outside: boolean;
}

/**
 * Acomoda las visitas de UN día en la grilla de 9 a 19 h: posición y alto en px,
 * y columna para las que se pisan (lado a lado, nunca una sobre otra).
 */
export function dayLayout<T extends { start: string; end: string }>(visits: T[], timeZone: string = DEFAULT_TZ): DayBlock<T>[] {
  const gridStart = GRID_START_HOUR * 60;
  const gridEnd = GRID_END_HOUR * 60;
  const items = visits
    .map((visit) => {
      const s = minutesOfDay(visit.start, timeZone);
      const rawDur = (Date.parse(visit.end) - Date.parse(visit.start)) / 60000;
      const dur = Math.max(Number.isFinite(rawDur) ? rawDur : 0, MIN_BLOCK_MIN);
      const outside = s < gridStart || s >= gridEnd;
      const cs = Math.min(Math.max(s, gridStart), gridEnd - MIN_BLOCK_MIN);
      const ce = Math.min(cs + dur, gridEnd);
      return { visit, cs, ce, outside, col: 0, cols: 1 };
    })
    .sort((a, b) => a.cs - b.cs || a.ce - b.ce);

  // Grupos de visitas encadenadas por superposición; dentro de cada uno, columnas en orden de llegada.
  let group: typeof items = [];
  let groupEnd = -1;
  const colEnds: number[] = [];
  const flush = () => { for (const g of group) g.cols = colEnds.length; group = []; colEnds.length = 0; };
  for (const it of items) {
    if (group.length && it.cs >= groupEnd) flush();
    let col = colEnds.findIndex((end) => end <= it.cs);
    if (col === -1) { col = colEnds.length; colEnds.push(it.ce); } else colEnds[col] = it.ce;
    it.col = col;
    group.push(it);
    groupEnd = Math.max(groupEnd, it.ce);
  }
  flush();

  const px = GRID_ROW_PX / 60;
  return items.map((it) => ({
    visit: it.visit,
    top: (it.cs - gridStart) * px,
    height: (it.ce - it.cs) * px,
    col: it.col,
    cols: it.cols,
    outside: it.outside,
  }));
}

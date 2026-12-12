// Búsqueda, filtro y orden de "Mis proyectos" en la dirección de la página
// (?q=&estado=&orden=): al entrar a un proyecto y volver con atrás, la lista
// queda como estaba. La página (servidor) los lee para el primer render y la
// vista los escribe al cambiar, sin navegar.

export type FiltroEstado = 'all' | 'published' | 'draft';
export type OrdenProyectos = 'editados' | 'nombre' | 'falta';

export interface ProyectosFiltros {
  q: string;
  estado: FiltroEstado;
  orden: OrdenProyectos;
}

export const FILTROS_POR_DEFECTO: ProyectosFiltros = { q: '', estado: 'all', orden: 'editados' };

const ESTADO_EN_URL: Record<Exclude<FiltroEstado, 'all'>, string> = { published: 'publicados', draft: 'borradores' };
const ORDENES_EN_URL: Exclude<OrdenProyectos, 'editados'>[] = ['nombre', 'falta'];

type Params = Record<string, string | string[] | undefined>;
const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** Lo que diga la dirección; lo que no se entienda queda por defecto. */
export function filtrosDeUrl(sp: Params | URLSearchParams): ProyectosFiltros {
  const get = (k: string) => (sp instanceof URLSearchParams ? sp.get(k) ?? '' : uno(sp[k]));
  const estado = (Object.entries(ESTADO_EN_URL).find(([, v]) => v === get('estado'))?.[0] ?? 'all') as FiltroEstado;
  const orden = ORDENES_EN_URL.find((o) => o === get('orden')) ?? 'editados';
  return { q: get('q').slice(0, 100), estado, orden };
}

/** "?q=torre&estado=borradores" — vacío con todo por defecto. */
export function urlDeFiltros(f: ProyectosFiltros): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set('q', f.q);
  if (f.estado !== 'all') p.set('estado', ESTADO_EN_URL[f.estado]);
  if (f.orden !== 'editados') p.set('orden', f.orden);
  const s = p.toString();
  return s ? `?${s}` : '';
}

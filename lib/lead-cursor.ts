import { z } from 'zod';

// Paginado de consultas por cursor: "<created_at>|<id>" de la última de la
// página. Fecha + id por si dos llegan en el mismo instante; así una consulta
// que cambia de etapa o se descarta mientras se pagina no corre a las demás.
// Lo usan la bandeja de Consultas (empresa) y el tablero de cada proyecto.

const CURSOR_AT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/;

export const leadCursorOf = (l: { created_at: string; id: string }) => `${l.created_at}|${l.id}`;

/** El cursor validado entero (va dentro de un filtro .or() de PostgREST); null si está mal formado. */
export function parseLeadCursor(c: string): { at: string; id: string } | null {
  const i = c.lastIndexOf('|');
  if (i < 0) return null;
  const at = c.slice(0, i);
  const id = c.slice(i + 1);
  return CURSOR_AT.test(at) && z.uuid().safeParse(id).success ? { at, id } : null;
}

/** Filtro .or() para seguir después del cursor, en el sentido del orden. */
export function afterCursor(c: { at: string; id: string }, ascending: boolean): string {
  const op = ascending ? 'gt' : 'lt';
  const at = `"${c.at}"`;
  return `created_at.${op}.${at},and(created_at.eq.${at},id.${op}.${c.id})`;
}

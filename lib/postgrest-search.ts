// Prepara un texto de búsqueda para meterlo en un filtro `.or('x.ilike.%q%,...')`
// de PostgREST: saca los caracteres que rompen la sintaxis de .or() (, ( ) "),
// recorta a 100 caracteres y escapa los comodines de ILIKE (\ % _). Se recorta
// antes de escapar para no dejar una barra suelta al final.
export function escapeForOrIlike(q: string): string {
  return q
    .replace(/[,()"]/g, '')
    .trim()
    .slice(0, 100)
    .trim()
    .replace(/[\\%_]/g, (c) => `\\${c}`);
}

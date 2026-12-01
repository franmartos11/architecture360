// La descripción larga del proyecto es de varios párrafos; como meta
// description Google muestra ~155 caracteres y corta en cualquier lado.
// Primer párrafo, hasta la última oración que entre (o cortado en una
// palabra con «…» si la primera ya es más larga).
const MAX_DESCRIPCION = 160;
export function resumenCorto(texto: string): string {
  const parrafo = texto.trim().split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim();
  if (parrafo.length <= MAX_DESCRIPCION) return parrafo;
  const oraciones = parrafo.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [];
  let acumulado = '';
  for (const o of oraciones) {
    if ((acumulado + o).trim().length > MAX_DESCRIPCION) break;
    acumulado += o;
  }
  if (acumulado.trim()) return acumulado.trim();
  const corte = parrafo.slice(0, MAX_DESCRIPCION - 1);
  return `${corte.slice(0, corte.lastIndexOf(' ') > 0 ? corte.lastIndexOf(' ') : corte.length).replace(/[\s,;:]+$/, '')}…`;
}

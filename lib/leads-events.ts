// Aviso, dentro de la pestaña, de que cambió alguna consulta (etapa, descarte,
// una nueva, una visita agendada). El menú lateral lo escucha y vuelve a pedir
// solo el número de "sin contactar" (/api/admin/empresa/sin-contactar), sin
// volver a armar la página en el servidor (router.refresh).
export const LEADS_CHANGED_EVENT = 'atrium:leads-changed';

export function notifyLeadsChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(LEADS_CHANGED_EVENT));
}

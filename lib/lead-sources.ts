// Orígenes de una consulta (leads.source) en palabras: un solo lugar para
// Consultas, el Tablero de la empresa, el tablero de leads del proyecto y el
// historial (lib/lead-events). Puro: lo usan cliente y servidor.

/** Nombre corto del origen (chips, columnas). */
export const SOURCE_LABELS: Record<string, string> = {
  whatsapp_bot: 'WhatsApp',
  chat_web: 'Chat del sitio',
  sitio: 'Sitio',
  web: 'Sitio',
  manual: 'Carga manual',
};

/** Cómo sigue "Consultó por el proyecto…" según el origen. */
const ORIGIN_PHRASES: Record<string, string> = {
  whatsapp_bot: 'desde WhatsApp',
  chat_web: 'desde el chat del sitio',
  sitio: 'desde el sitio',
  web: 'desde el sitio',
  manual: '(carga manual)',
};

/** Primer ítem del historial de la consulta. */
const ARRIVAL_TEXTS: Record<string, string> = {
  whatsapp_bot: 'Llegó por WhatsApp',
  chat_web: 'Llegó por el chat del sitio',
  sitio: 'Llegó por el formulario del sitio',
  manual: 'Cargada a mano',
};

/** Nombre corto; un origen desconocido va tal cual; sin origen, null. */
export function sourceLabel(source: string | null | undefined): string | null {
  if (!source) return null;
  return SOURCE_LABELS[source] ?? source;
}

/** Frase para "Consultó por la unidad 3B desde WhatsApp"; sin origen, null. */
export function sourceOrigin(source: string | null | undefined): string | null {
  if (!source) return null;
  return ORIGIN_PHRASES[source] ?? `desde ${source}`;
}

export function arrivalText(source: string | null | undefined): string {
  return (source && ARRIVAL_TEXTS[source]) || 'Llegó la consulta';
}

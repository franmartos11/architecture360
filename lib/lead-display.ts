// Cómo se muestra una consulta en el panel (Consultas, Tablero de la empresa):
// nombre y unidad en palabras. Puro: lo usan cliente y servidor.

import type { Locale } from '@/lib/i18n/locales';

/**
 * Unidad por la que consultó, o null si consultó por el proyecto. Los
 * formularios del sitio guardan "General" cuando no se eligió unidad: no es una unidad.
 */
export function leadUnitName(unitName: string | null | undefined): string | null {
  const u = unitName?.trim();
  return u && u.toLowerCase() !== 'general' ? u : null;
}

/** Nombre para mostrar: el nombre, si no el mail, si no el teléfono. */
export function leadDisplayName(l: { name: string | null; email?: string | null; phone?: string | null }): string {
  return l.name?.trim() || l.email?.trim() || l.phone?.trim() || 'Sin nombre';
}

/** Primer renglón del mensaje, para la tarjeta de la bandeja; null si no escribió nada. */
export function messagePreview(message: string | null | undefined): string | null {
  const line = message?.split('\n').map((s) => s.trim()).find(Boolean);
  return line || null;
}

/**
 * Primer mensaje de WhatsApp para una consulta: "¡Hola Lucía! Te escribo por tu
 * consulta sobre la unidad D2-A de Torre Norte." Se puede cambiar antes de mandarlo.
 */
export function whatsappGreeting(l: { name: string | null; unitName: string | null; projectName: string; locale?: Locale }): string {
  const first = l.name?.trim().split(/\s+/)[0];
  if (l.locale === 'en') {
    const about = l.unitName
      ? ` on unit ${l.unitName}${l.projectName ? ` at ${l.projectName}` : ''}`
      : l.projectName ? ` on ${l.projectName}` : '';
    return `Hi${first ? ` ${first}` : ''}! I'm writing about your inquiry${about}.`;
  }
  const about = l.unitName
    ? ` sobre la unidad ${l.unitName}${l.projectName ? ` de ${l.projectName}` : ''}`
    : l.projectName ? ` sobre ${l.projectName}` : '';
  return `¡Hola${first ? ` ${first}` : ''}! Te escribo por tu consulta${about}.`;
}

/** El link de WhatsApp con el mensaje ya escrito. */
export function withWhatsappText(link: string, text: string): string {
  return `${link}${link.includes('?') ? '&' : '?'}text=${encodeURIComponent(text)}`;
}

// Datos de la landing de Atrium (app/page.tsx) que dependen de decisiones
// comerciales, no del código. Mientras un valor esté en null, lo que depende
// de él no se muestra (nunca un botón que lleve a ninguna parte).

export const LANDING = {
  /**
   * Slug de un proyecto publicado, con el chat del sitio prendido, que se
   * pueda mostrar a cualquiera. Habilita "Ver un proyecto de ejemplo" y
   * "Probá el asistente" (que lo abre con la charla abierta, ?chat=1).
   */
  demoSlug: null as string | null,
  /** WhatsApp de ventas de Atrium: solo dígitos, con código de país (ej. 5491155551234). */
  whatsappVentas: null as string | null,
};

const MENSAJE_VENTAS = 'Hola, quiero conocer Atrium para mi desarrollo.';

/** Link al proyecto de ejemplo; con `chat`, llega con el asistente abierto. */
export function demoHref(chat = false, slug = LANDING.demoSlug): string | null {
  const limpio = slug?.trim();
  if (!limpio) return null;
  return `/proyecto/${encodeURIComponent(limpio)}${chat ? '?chat=1' : ''}`;
}

/** Link de WhatsApp a ventas con el primer mensaje escrito. */
export function whatsappVentasHref(numero = LANDING.whatsappVentas): string | null {
  const digitos = numero?.replace(/\D/g, '');
  if (!digitos || digitos.length < 8) return null;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(MENSAJE_VENTAS)}`;
}

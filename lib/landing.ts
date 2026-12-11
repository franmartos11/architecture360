// Datos de la landing de Atrium (app/page.tsx) que dependen de decisiones
// comerciales, no del código. Mientras un valor esté en null, lo que depende
// de él no se muestra (nunca un botón que lleve a ninguna parte).

export const LANDING = {
  /**
   * Slug del proyecto que se muestra de ejemplo. Habilita "Ver un proyecto de
   * ejemplo" mientras esté publicado, y "Probá el asistente" (que lo abre con
   * la charla abierta, ?chat=1) mientras además tenga el chat del sitio
   * prendido. La página lo verifica en cada render (ver landingDemo), así que
   * despublicarlo saca los botones solo.
   */
  demoSlug: 'duplex-rincones-de-manantiales-2' as string | null,
  /** WhatsApp de ventas de Atrium: solo dígitos, con código de país (ej. 5491155551234). */
  whatsappVentas: '5493517878609' as string | null,
};

const MENSAJE_VENTAS = 'Hola, quiero conocer Atrium para mi desarrollo.';

export interface LandingDemo {
  /** Sitio del proyecto de ejemplo. */
  proyecto: string;
  /** El mismo sitio con el asistente abierto; null si el chat está apagado. */
  asistente: string | null;
}

/**
 * Links del proyecto de ejemplo según cómo está hoy: sin publicar no hay
 * ninguno (el link daría "Proyecto no encontrado") y sin chat del sitio no
 * hay "Probá el asistente" (llegaría a un sitio sin burbuja).
 */
export function landingDemo(
  slug: string | null,
  publicado: { chat?: unknown } | null | undefined,
): LandingDemo | null {
  const proyecto = demoHref(false, slug);
  if (!proyecto || !publicado) return null;
  return { proyecto, asistente: publicado.chat ? demoHref(true, slug) : null };
}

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

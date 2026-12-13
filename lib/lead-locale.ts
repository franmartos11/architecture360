// Idioma del lead (el del comprador que dejó el contacto). Sin imports de
// next/react: lo usan la API de leads, el chat y el panel.

import { DEFAULT_LOCALE, type Locale } from '@/lib/i18n/locales';

/** Solo "en" es inglés; cualquier otro valor (o ausente) cae en castellano. */
export function leadLocale(v: unknown): Locale {
  return v === 'en' ? 'en' : DEFAULT_LOCALE;
}

/** Marca que se agrega al texto del equipo cuando el comprador habla inglés. */
export function marcaIdioma(locale: Locale): string | null {
  return locale === 'en' ? 'Habla inglés' : null;
}

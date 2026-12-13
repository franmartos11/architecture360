import type { Locale } from '@/lib/i18n/locales';

/**
 * Link a la ficha PDF de una unidad (uuid), con el ref de la inmobiliaria si
 * lo hay. En inglés suma lang=en (la ruta lo respeta si el proyecto tiene
 * inglés); en castellano, el link de siempre.
 */
export function fichaHref(slug: string, unitDbId: string, ref: string | null, locale: Locale = 'es'): string {
  const base = `/api/ficha/${encodeURIComponent(slug)}/${encodeURIComponent(unitDbId)}`;
  const params = [ref && `ref=${encodeURIComponent(ref)}`, locale !== 'es' && `lang=${locale}`].filter(Boolean);
  return params.length ? `${base}?${params.join('&')}` : base;
}

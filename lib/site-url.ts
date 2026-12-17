/**
 * Dirección de la plataforma sin barra final, o null si no hay ninguna
 * cargada. Sale de NEXT_PUBLIC_SITE_URL; si no está, en Vercel se usa el
 * dominio de producción del proyecto (VERCEL_PROJECT_PRODUCTION_URL, que
 * Vercel define solo). Para lo que decide "¿este host es de la plataforma?"
 * o arma links al panel: ahí localhost no sirve de respaldo.
 *
 * Antes isPlatformHost leía solo NEXT_PUBLIC_SITE_URL: con el dominio nuevo
 * (www.atrium360.app) y esa variable vacía, el proxy tomaba el dominio de la
 * plataforma por el de un cliente y /admin respondía 404 en blanco.
 */
export function configuredSiteUrl(): string | null {
  const configurada = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const url = configurada || (vercel ? `https://${vercel}` : '');
  return url ? url.replace(/\/+$/, '') : null;
}

/**
 * Dirección pública del sitio, sin barra final: configuredSiteUrl() y, solo
 * en local, localhost. Antes producción quedaba con canonical, sitemap y
 * og:image apuntando a http://localhost:3000.
 */
export function siteUrl(): string {
  return configuredSiteUrl() ?? 'http://localhost:3000';
}

/** Hostname de configuredSiteUrl(), en minúsculas; null si no hay o está mal formada. */
export function configuredSiteHostname(): string | null {
  const url = configuredSiteUrl();
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

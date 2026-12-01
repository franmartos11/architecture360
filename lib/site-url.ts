/**
 * Dirección pública del sitio, sin barra final. Sale de NEXT_PUBLIC_SITE_URL;
 * si no está cargada, en Vercel se usa el dominio de producción del proyecto
 * (VERCEL_PROJECT_PRODUCTION_URL, que Vercel define solo). Solo en local cae
 * a localhost: antes producción quedaba con canonical, sitemap y og:image
 * apuntando a http://localhost:3000.
 */
export function siteUrl(): string {
  const configurada = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const url = configurada || (vercel ? `https://${vercel}` : 'http://localhost:3000');
  return url.replace(/\/+$/, '');
}

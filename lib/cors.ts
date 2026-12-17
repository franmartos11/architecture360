// Quién puede llamar a /api/** desde un browser. El objetivo es que SOLO
// el propio frontend (este sitio) pueda hacer fetch/XHR contra el
// backend — no bloquea a curl/servidores (esos no mandan Origin, y no hay
// forma de distinguirlos de una petición legítima sin Origin de todos
// modos), pero sí bloquea que un browser en OTRO sitio llegue a leer la
// respuesta, y de paso corta la petición completa vía el chequeo en
// proxy.ts antes de que llegue al handler.
//
// Mismo criterio de "dominio propio" que usa proxy.ts / lib/project-host.ts:
// mientras no haya NEXT_PUBLIC_ROOT_DOMAIN configurado, el sitio vive en
// localhost (dev), en NEXT_PUBLIC_SITE_URL o en el dominio que Vercel le
// asigna al deploy (VERCEL_URL / VERCEL_BRANCH_URL / VERCEL_PROJECT_PRODUCTION_URL),
// contemplando tanto apex como www para el dominio principal.

function parseOrigin(origin: string): URL | null {
  try {
    return new URL(origin);
  } catch {
    return null;
  }
}

function isLocalDevOrigin(url: URL): boolean {
  if (url.protocol !== 'http:') return false;
  return (
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname === '[::1]' ||
    url.hostname.endsWith('.localhost')
  );
}

function sameApexOrWww(hostname: string, targetHost: string): boolean {
  const normalized = targetHost.trim().toLowerCase().replace(/\.$/, '');
  if (!normalized) return false;
  const apex = normalized.replace(/^www\./, '');
  return hostname === apex || hostname === `www.${apex}`;
}

// VERCEL_URL / VERCEL_BRANCH_URL / VERCEL_PROJECT_PRODUCTION_URL vienen sin
// protocolo (ej. "my-app-abc123.vercel.app") — las provee Vercel
// automáticamente en cada deploy, no hace falta configurarlas a mano.
function isOwnVercelOrigin(url: URL): boolean {
  if (url.protocol !== 'https:' || url.port !== '') return false;
  const exactHosts = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .map(h => h?.trim().toLowerCase())
    .filter((h): h is string => !!h);
  if (exactHosts.includes(url.hostname)) return true;

  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodHost && sameApexOrWww(url.hostname, prodHost)) return true;

  return false;
}

function isConfiguredSiteOrigin(url: URL): boolean {
  if (url.protocol !== 'https:' || url.port !== '') return false;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!siteUrl) return false;
  const parsed = parseOrigin(siteUrl);
  if (!parsed || parsed.protocol !== 'https:' || parsed.port !== '') return false;
  return sameApexOrWww(url.hostname, parsed.hostname);
}

function isRootDomainOrigin(url: URL): boolean {
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim().toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (!root || url.protocol !== 'https:' || url.port !== '') return false;
  return url.hostname === root || url.hostname.endsWith(`.${root}`);
}

/**
 * `origin` es lo que manda el browser en el header `Origin` — null cuando
 * la petición no vino de un fetch/XHR cross-context (curl, server-to-server,
 * health checks, o un fetch same-origin en algunos navegadores/métodos).
 * Sin Origin no hay nada que CORS pueda proteger — se deja pasar; lo que
 * SÍ bloquea esto es un browser en otro sitio tratando de pegarle a la API.
 */
export function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return true;
  const url = parseOrigin(origin);
  if (!url) return false;
  if (process.env.NODE_ENV !== 'production' && isLocalDevOrigin(url)) return true;
  if (isOwnVercelOrigin(url)) return true;
  if (isConfiguredSiteOrigin(url)) return true;
  if (isRootDomainOrigin(url)) return true;
  return false;
}

function normalizePortlessHost(host: string, proto: string): string {
  const clean = host.trim().toLowerCase();
  if (proto === 'https' && clean.endsWith(':443')) return clean.slice(0, -4);
  if (proto === 'http' && clean.endsWith(':80')) return clean.slice(0, -3);
  return clean;
}

/**
 * ¿El Origin del browser coincide exactamente (esquema + host + puerto) con
 * el Host que recibió este pedido? En un navegador tanto Origin como Host son
 * headers protegidos (el JS de otro sitio no puede falsificarlos), así que
 * coinciden solo en peticiones same-origin reales.
 */
export function isSameRequestOrigin(
  origin: string | null,
  requestHost: string | null,
  requestProto: string | null
): boolean {
  if (!origin || !requestHost || !requestProto) return false;
  const originUrl = parseOrigin(origin);
  if (!originUrl) return false;

  const proto = requestProto.split(',')[0].trim().toLowerCase().replace(/:$/, '');
  const originProto = originUrl.protocol.replace(/:$/, '').toLowerCase();
  if (!proto || originProto !== proto) return false;

  const targetHost = requestHost.split(',')[0].trim();
  if (!targetHost) return false;

  return normalizePortlessHost(originUrl.host, originProto) === normalizePortlessHost(targetHost, proto);
}

/**
 * Headers a sumarle a CUALQUIER respuesta de /api/** cuando el origin está
 * permitido (o no vino ninguno) — tanto la respuesta real como el preflight
 * OPTIONS los necesitan, así que es la misma función para los dos casos.
 */
export function corsHeaders(origin: string | null): Record<string, string> {
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

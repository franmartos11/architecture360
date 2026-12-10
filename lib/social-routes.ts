// Rutas de la red social que el proxy corta cuando FEATURES.social está
// apagado. El código de esas rutas sigue existiendo (y testeándose): esto
// solo decide qué no se sirve. Se compara por segmento entero, así
// /feedback o /api/postsx no caen por accidente.
const PREFIXES = [
  '/feed',
  '/mensajes',
  '/guardados',
  '/etiqueta',
  '/directorio',
  '/api/posts',
  '/api/post-comments',
  '/api/conversations',
  '/api/follows',
  '/api/notifications',
  '/api/blocks',
  '/api/reports',
  '/api/events',
  '/api/profiles/suggestions',
];

const PORTFOLIO_SOCIAL = /^\/portfolio\/[^/]+\/(seguidores|siguiendo)(\/|$)/;

export function isSocialRoute(pathname: string): boolean {
  if (PORTFOLIO_SOCIAL.test(pathname)) return true;
  return PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

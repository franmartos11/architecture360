// Corte de acceso del panel según el estado de la empresa de la cuenta.
// Lo usa proxy.ts; es una función pura para poder probarla sin Supabase.
import { isPlatformAdminEmail } from '@/lib/platform-admin';

export type AccessState = 'approved' | 'pending' | 'blocked' | 'none' | 'trial' | 'trial_expired';

export type AccessGateDecision =
  | { kind: 'pass' }
  | { kind: 'redirect'; to: '/admin/acceso' }
  | { kind: 'forbidden' }
  | { kind: 'not-found' };

// Rutas que cualquier cuenta con sesión puede usar sin empresa aprobada
// (para poder pedir acceso, ver el portfolio propio y editar el perfil).
const ALWAYS_OPEN = [
  '/admin/login',
  '/admin/signup',
  '/admin/auth/callback',
  '/admin/acceso',
  '/api/admin/acceso',
  '/admin/portfolio',
  '/api/admin/profile',
];
const PLATFORM_ONLY = ['/admin/plataforma', '/api/admin/plataforma'];

// Match por segmentos: `/admin/portfolio` y `/admin/portfolio/x` sí,
// `/admin/portfolios-raros` no.
const matches = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

export function accessGateDecision(args: {
  pathname: string;
  state: AccessState;
  email: string | null;
}): AccessGateDecision {
  const { pathname, state, email } = args;
  if (PLATFORM_ONLY.some((b) => matches(pathname, b))) {
    return isPlatformAdminEmail(email) ? { kind: 'pass' } : { kind: 'not-found' };
  }
  if (ALWAYS_OPEN.some((b) => matches(pathname, b))) return { kind: 'pass' };
  if (state === 'approved' || state === 'trial' || state === 'trial_expired') return { kind: 'pass' };
  return pathname.startsWith('/api/admin') ? { kind: 'forbidden' } : { kind: 'redirect', to: '/admin/acceso' };
}

// Mismo criterio de deploy que requireProjectAccess: si la función SQL todavía
// no existe (la app salió antes que el SQL), no se deja a todos afuera.
export function isMissingFunctionError(error: { code?: string }): boolean {
  return error.code === 'PGRST202' || error.code === '42883';
}

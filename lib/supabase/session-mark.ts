// Marca de "sesión ya validada" que el proxy le pasa al servidor.
//
// En /admin y /api/admin el proxy valida la sesión con la API de Auth
// (supabase.auth.getUser(), una ida y vuelta de red). Antes, el layout y las
// rutas la volvían a validar con otra ida y vuelta en el mismo request. Ahora
// el proxy, después de validarla, agrega al request un header con el id y el
// mail del usuario, firmado con HMAC-SHA256 y una clave que solo tiene el
// servidor. getSessionUser() (lib/supabase/auth.ts) lo lee y, si la firma
// coincide, no vuelve a llamar a Auth.
//
// Un header mandado desde afuera no sirve: sin la clave no se puede firmar, y
// en /admin y /api/admin el proxy siempre lo pisa o lo borra. Sin marca válida,
// getSessionUser() valida con Auth como siempre.
//
// Sin 'server-only': lo importa el proxy. Solo Web Crypto (andan en Node y en
// el runtime del proxy).

export const SESSION_MARK_HEADER = 'x-atrium-session';

export interface MarkedUser {
  id: string;
  email: string | undefined;
}

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array | null {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

async function sign(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload))));
}

// Comparación en tiempo constante (no corta en el primer carácter distinto).
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const defaultSecret = () => process.env.SUPABASE_SERVICE_ROLE_KEY;

/** La marca para un usuario recién validado con Auth; null sin clave (no se marca nada). */
export async function signSessionMark(user: MarkedUser, secret: string | undefined = defaultSecret()): Promise<string | null> {
  if (!secret) return null;
  const payload = toBase64Url(encoder.encode(JSON.stringify({ id: user.id, email: user.email ?? null })));
  return `${payload}.${await sign(payload, secret)}`;
}

/** El usuario de una marca con firma válida; null si no hay marca, está mal armada o la firma no coincide. */
export async function readSessionMark(value: string | null | undefined, secret: string | undefined = defaultSecret()): Promise<MarkedUser | null> {
  if (!value || !secret) return null;
  const dot = value.indexOf('.');
  if (dot <= 0) return null;
  const payload = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  if (!sameString(signature, await sign(payload, secret))) return null;
  const bytes = fromBase64Url(payload);
  if (!bytes) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(bytes)) as { id?: unknown; email?: unknown };
    if (typeof data.id !== 'string' || !data.id) return null;
    return { id: data.id, email: typeof data.email === 'string' ? data.email : undefined };
  } catch {
    return null;
  }
}

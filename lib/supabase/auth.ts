import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import type { User } from '@supabase/supabase-js';
import { createClient } from './server';
import { SESSION_MARK_HEADER, readSessionMark } from './session-mark';

// supabase.auth.getUser() hace un round trip de red a la API de Auth de
// Supabase para validar el token. En un mismo render de SSR se lo llama
// desde varios lugares (el layout de /admin, el layout de proyecto,
// requireProjectAccess) — React.cache() colapsa todas esas llamadas a UNA
// sola por request. Fuera de un render (route handlers) se comporta como
// una llamada normal, sin efecto negativo.
export const getRequestUser = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
});

/** Lo que casi todo el panel necesita de quien pide: quién es y su mail. */
export type SessionUser = Pick<User, 'id' | 'email'>;

/**
 * Quién pide, sin volver a llamar a Auth si el proxy ya validó la sesión en
 * este request (/admin y /api/admin): lo lee de la marca firmada que dejó el
 * proxy (lib/supabase/session-mark.ts). Sin marca válida (rutas que el proxy no
 * valida, como /api/settings, o fuera de un request), valida con Auth como
 * getRequestUser. Para datos de la cuenta que no están en la marca (p. ej.
 * email_confirmed_at), usar getRequestUser.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  try {
    const marked = await readSessionMark((await headers()).get(SESSION_MARK_HEADER));
    if (marked) return marked;
  } catch {
    // Fuera de un request (tests, scripts): no hay headers.
  }
  const user = await getRequestUser();
  return user ? { id: user.id, email: user.email } : null;
});

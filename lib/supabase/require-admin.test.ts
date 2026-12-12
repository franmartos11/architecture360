import { describe, it, expect, vi, beforeEach } from 'vitest';

// requireAdminUser es una delegación pura a getSessionUser (lib/supabase/auth.ts,
// que lee la marca firmada del proxy o valida con Auth, en React.cache()) — se
// mockea en ese límite en vez de re-probar los internals de React.cache,
// que no son código propio.
vi.mock('./auth', () => ({ getSessionUser: vi.fn() }));
vi.mock('server-only', () => ({}));

import { getSessionUser } from './auth';
import { requireAdminUser } from './require-admin';

describe('requireAdminUser', () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset();
  });

  it('devuelve null si no hay sesión', async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null as never);
    expect(await requireAdminUser()).toBeNull();
  });

  it('devuelve el usuario tal cual cuando hay sesión — sin lógica extra propia', async () => {
    const user = { id: 'admin-1' };
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    expect(await requireAdminUser()).toEqual(user);
  });
});

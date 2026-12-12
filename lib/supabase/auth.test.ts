import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
// React.cache sin efecto: cada llamada se evalúa (el cache por request no es código propio).
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), cache: <T,>(fn: T) => fn }));
const headerValue = vi.fn<() => string | null>();
const headersMock = vi.fn(async () => ({ get: () => headerValue() }));
vi.mock('next/headers', () => ({ headers: () => headersMock() }));
const getUser = vi.fn();
vi.mock('./server', () => ({ createClient: vi.fn(async () => ({ auth: { getUser } })) }));

import { getSessionUser } from './auth';
import { signSessionMark } from './session-mark';

beforeEach(() => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'clave-de-prueba');
  headerValue.mockReset().mockReturnValue(null);
  headersMock.mockClear();
  getUser.mockReset().mockResolvedValue({ data: { user: { id: 'u-auth', email: 'auth@acme.com', email_confirmed_at: 'x' } } });
});

describe('getSessionUser', () => {
  it('con la marca firmada del proxy: no vuelve a llamar a Auth', async () => {
    headerValue.mockReturnValue(await signSessionMark({ id: 'u-1', email: 'ana@acme.com' }));
    expect(await getSessionUser()).toEqual({ id: 'u-1', email: 'ana@acme.com' });
    expect(getUser).not.toHaveBeenCalled();
  });

  it('sin marca (ruta que el proxy no valida): valida con Auth', async () => {
    expect(await getSessionUser()).toEqual({ id: 'u-auth', email: 'auth@acme.com' });
    expect(getUser).toHaveBeenCalledTimes(1);
  });

  it('marca falsificada: la ignora y valida con Auth', async () => {
    headerValue.mockReturnValue(await signSessionMark({ id: 'admin', email: 'admin@acme.com' }, 'otra-clave'));
    expect(await getSessionUser()).toEqual({ id: 'u-auth', email: 'auth@acme.com' });
  });

  it('fuera de un request (headers tira): valida con Auth', async () => {
    headersMock.mockRejectedValueOnce(new Error('outside request scope'));
    expect(await getSessionUser()).toEqual({ id: 'u-auth', email: 'auth@acme.com' });
  });

  it('sin sesión: null', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect(await getSessionUser()).toBeNull();
  });
});

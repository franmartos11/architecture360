import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/auth', () => ({ getRequestUser: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitOrRespond: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
const pendientes: Promise<unknown>[] = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => { pendientes.push(Promise.resolve().then(fn)); },
}));

import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { sendEmail } from '@/lib/email';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const req = (body: unknown) => jsonRequest('http://localhost/api/admin/acceso/solicitar', body);

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

describe('POST /api/admin/acceso/solicitar', () => {
  beforeEach(() => {
    pendientes.length = 0;
    vi.mocked(sendEmail).mockClear();
    vi.mocked(rateLimitOrRespond).mockClear();
    vi.mocked(getRequestUser).mockReset().mockResolvedValue({ id: 'u1', email: 'a@b.c' } as never);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(getRequestUser).mockResolvedValue(null);
    expect((await POST(req({ companyName: 'X' }))).status).toBe(401);
  });

  it('nombre vacío: 400', async () => {
    setup([]);
    expect((await POST(req({ companyName: '   ' }))).status).toBe(400);
  });

  it('rate limit: 3 por hora por usuario', async () => {
    setup([{ data: { id: 'm' } }]);
    await POST(req({ companyName: 'X' }));
    expect(rateLimitOrRespond).toHaveBeenCalledWith({ key: 'acceso-solicitar:user:u1', windowSeconds: 3600, max: 3 });
  });

  it('ya en una empresa: 409', async () => {
    const supabase = setup([{ data: { id: 'm1' } }]);
    const res = await POST(req({ companyName: 'X' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Ya pertenecés a una empresa.');
    expect(supabase.from).toHaveBeenCalledTimes(1);
    expect(supabase.from.mock.results[0].value.select).toHaveBeenCalledWith('user_id');
  });

  it('ok: 201, crea empresa pending y miembro administrador, y avisa al admin global', async () => {
    const supabase = setup([
      { data: null }, // company_members: no tiene
      { data: { id: 'c1' }, error: null }, // insert companies
      { error: null }, // insert company_members
    ]);
    const res = await POST(req({ companyName: ' Mi Empresa ', note: 'hola' }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ companyId: 'c1' });

    const empresa = supabase.from.mock.results[1].value.insert.mock.calls[0][0];
    expect(empresa).toMatchObject({ name: 'Mi Empresa', status: 'pending', requested_by: 'u1', request_note: 'hola' });
    const miembro = supabase.from.mock.results[2].value.insert.mock.calls[0][0];
    expect(miembro).toEqual({ company_id: 'c1', user_id: 'u1', role: 'administrador' });

    await Promise.all(pendientes);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'franmartos11@gmail.com', subject: 'Nueva empresa pidió acceso: Mi Empresa' })
    );
  });

  it('carrera (unique de user_id): borra la empresa recién creada y da 409', async () => {
    const supabase = setup([
      { data: null },
      { data: { id: 'c1' }, error: null },
      { error: { code: '23505', message: 'dup' } },
      { error: null }, // delete companies
    ]);
    const res = await POST(req({ companyName: 'X' }));
    expect(res.status).toBe(409);
    expect(supabase.from).toHaveBeenNthCalledWith(4, 'companies');
    expect(supabase.from.mock.results[3].value.delete).toHaveBeenCalled();
    await Promise.all(pendientes);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

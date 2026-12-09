import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/auth', () => ({ getRequestUser: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { DELETE } from './route';

const call = () => DELETE();

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

describe('DELETE /api/admin/acceso/solicitud', () => {
  beforeEach(() => {
    vi.mocked(getRequestUser).mockReset().mockResolvedValue({ id: 'u1', email: 'a@b.c' } as never);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(getRequestUser).mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it('sin empresa: 404', async () => {
    const supabase = setup([{ data: null }]);
    expect((await call()).status).toBe(404);
    expect(supabase.from).toHaveBeenCalledTimes(1);
    expect(supabase.from.mock.results[0].value.select).toHaveBeenCalledWith('company_id');
  });

  it('empresa ya aprobada o bloqueada: 409 sin borrar nada', async () => {
    for (const status of ['approved', 'blocked']) {
      const supabase = setup([{ data: { company_id: 'c1' } }, { data: { status } }]);
      const res = await call();
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe('Tu pedido ya fue resuelto.');
      expect(supabase.from).toHaveBeenCalledTimes(2);
    }
  });

  it('con otros miembros: 409 sin borrar nada', async () => {
    const supabase = setup([
      { data: { company_id: 'c1' } },
      { data: { status: 'pending' } },
      { data: [{ user_id: 'u1' }, { user_id: 'u2' }] },
    ]);
    expect((await call()).status).toBe(409);
    expect(supabase.from).toHaveBeenCalledTimes(3);
  });

  it('único miembro de una empresa pending: borra la empresa (solo si sigue pending) y 200', async () => {
    const supabase = setup([
      { data: { company_id: 'c1' } },
      { data: { status: 'pending' } },
      { data: [{ user_id: 'u1' }] },
      { data: [{ id: 'c1' }], error: null },
    ]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(supabase.from).toHaveBeenNthCalledWith(4, 'companies');
    const del = supabase.from.mock.results[3].value;
    expect(del.delete).toHaveBeenCalled();
    expect(del.eq).toHaveBeenCalledWith('id', 'c1');
    expect(del.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('la aprobaron justo antes de borrar (0 filas): 409', async () => {
    setup([
      { data: { company_id: 'c1' } },
      { data: { status: 'pending' } },
      { data: [{ user_id: 'u1' }] },
      { data: [], error: null },
    ]);
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Tu pedido ya fue resuelto.');
  });

  it('error de la base al borrar: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([
      { data: { company_id: 'c1' } },
      { data: { status: 'pending' } },
      { data: [{ user_id: 'u1' }] },
      { data: null, error: { message: 'boom' } },
    ]);
    expect((await call()).status).toBe(500);
    spy.mockRestore();
  });
});

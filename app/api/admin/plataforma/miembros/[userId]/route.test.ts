import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { DELETE, PATCH } from './route';

const U1 = '2f0c6f0e-6f8e-4a53-9a43-0d6c3f0f0a11';
const del = (userId: string) =>
  DELETE(new Request(`http://localhost/api/admin/plataforma/miembros/${userId}`, { method: 'DELETE' }), {
    params: Promise.resolve({ userId }),
  });

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

describe('DELETE /api/admin/plataforma/miembros/[userId]', () => {
  beforeEach(() => {
    vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'admin' } as never);
  });

  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = setup([]);
    expect((await del(U1)).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('userId que no es uuid: 404', async () => {
    const supabase = setup([]);
    expect((await del('nope')).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('la persona no está en ninguna empresa: 404', async () => {
    setup([{ data: [], error: null }]);
    expect((await del(U1)).status).toBe(404);
  });

  it('saca a la persona aunque sea la única administradora (rescate) y filtra por user_id', async () => {
    const supabase = setup([{ data: [{ user_id: U1 }], error: null }]);
    expect((await del(U1)).status).toBe(200);
    expect(supabase.from).toHaveBeenCalledTimes(1);
    expect(supabase.from).toHaveBeenCalledWith('company_members');
    const chain = supabase.from.mock.results[0].value;
    expect(chain.delete).toHaveBeenCalled();
    expect(chain.eq).toHaveBeenCalledWith('user_id', U1);
  });

  it('error de la base: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: null, error: { message: 'boom' } }]);
    expect((await del(U1)).status).toBe(500);
    spy.mockRestore();
  });
});

describe('PATCH /api/admin/plataforma/miembros/[userId]', () => {
  const patch = (userId: string, body: unknown) =>
    PATCH(jsonRequest(`http://localhost/api/admin/plataforma/miembros/${userId}`, body, { method: 'PATCH' }), { params: Promise.resolve({ userId }) });

  beforeEach(() => {
    vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'admin' } as never);
  });

  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = setup([]);
    expect((await patch(U1, { role: 'editor' })).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('rol inválido: 400', async () => {
    const supabase = setup([]);
    expect((await patch(U1, { role: 'dueño' })).status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('cambia el rol aunque deje a la empresa sin administrador', async () => {
    const supabase = setup([{ data: [{ user_id: U1 }], error: null }]);
    expect((await patch(U1, { role: 'editor' })).status).toBe(200);
    const chain = supabase.from.mock.results[0].value;
    expect(chain.update).toHaveBeenCalledWith({ role: 'editor' });
    expect(chain.eq).toHaveBeenCalledWith('user_id', U1);
  });

  it('la persona no está en ninguna empresa: 404', async () => {
    setup([{ data: [], error: null }]);
    expect((await patch(U1, { role: 'gestor' })).status).toBe(404);
  });
});

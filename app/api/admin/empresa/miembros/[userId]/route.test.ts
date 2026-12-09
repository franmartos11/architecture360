import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireCompanyAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requireCompanyAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { PATCH, DELETE } from './route';

const U1 = '2f0c6f0e-6f8e-4a53-9a43-0d6c3f0f0a11';
const U2 = '3a1d7f1f-7a9f-4b64-8b54-1e7d4a1a1b22';
const company = { id: 'c1', name: 'Acme', status: 'approved' as const, maxProjects: 5, role: 'administrador' as const };
const params = (userId: string) => ({ params: Promise.resolve({ userId }) });
const patch = (userId: string, body: unknown) =>
  PATCH(jsonRequest('http://localhost/x', body, { method: 'PATCH' }), params(userId));
const del = (userId: string) => DELETE(new Request('http://localhost/x', { method: 'DELETE' }), params(userId));

const unico = [{ user_id: U1, role: 'administrador' }, { user_id: U2, role: 'editor' }];
const dos = [{ user_id: U1, role: 'administrador' }, { user_id: U2, role: 'administrador' }];

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

describe('miembros/[userId]', () => {
  beforeEach(() => {
    vi.mocked(requireCompanyAdmin).mockReset().mockResolvedValue({ user: { id: U1 }, company } as never);
  });

  it('editor: 403 en PATCH y DELETE', async () => {
    vi.mocked(requireCompanyAdmin).mockResolvedValue(null);
    expect((await patch(U2, { role: 'gestor' })).status).toBe(403);
    expect((await del(U2)).status).toBe(403);
  });

  it('rol inválido: 400', async () => {
    setup([]);
    expect((await patch(U2, { role: 'dueño' })).status).toBe(400);
  });

  it('bajar al único administrador: 409', async () => {
    const supabase = setup([{ data: unico }]);
    const res = await patch(U1, { role: 'editor' });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('La empresa tiene que tener al menos un administrador.');
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it('sacar al único administrador: 409', async () => {
    const supabase = setup([{ data: unico }]);
    expect((await del(U1)).status).toBe(409);
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it('con dos administradores se puede bajar a uno: 200 y filtra por empresa y usuario', async () => {
    const supabase = setup([{ data: dos }, { error: null }]);
    expect((await patch(U1, { role: 'gestor' })).status).toBe(200);
    const q = supabase.from.mock.results[1].value;
    expect(q.update.mock.calls[0][0]).toEqual({ role: 'gestor' });
    expect(q.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(q.eq).toHaveBeenCalledWith('user_id', U1);
  });

  it('con dos administradores se puede sacar a uno: 200', async () => {
    const supabase = setup([{ data: dos }, { error: null }]);
    expect((await del(U2)).status).toBe(200);
    const q = supabase.from.mock.results[1].value;
    expect(q.delete).toHaveBeenCalled();
    expect(q.eq).toHaveBeenCalledWith('company_id', 'c1');
  });

  it('miembro de otra empresa: 404 en PATCH y DELETE, sin escribir', async () => {
    const supabase = setup([{ data: unico }, { data: unico }]);
    const otro = '4b2e8a2a-8bad-4c75-9c65-2f8e5b2b2c33';
    expect((await patch(otro, { role: 'gestor' })).status).toBe(404);
    expect((await del(otro)).status).toBe(404);
    expect(supabase.from).toHaveBeenCalledTimes(2);
  });

  it('userId que no es uuid: 404', async () => {
    setup([]);
    expect((await del('abc')).status).toBe(404);
  });
});

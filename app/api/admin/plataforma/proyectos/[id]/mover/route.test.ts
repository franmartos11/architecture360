import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/revalidate-project', () => ({ revalidateProjectById: vi.fn().mockResolvedValue(undefined) }));
const pendientes: Promise<unknown>[] = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => { pendientes.push(Promise.resolve().then(fn)); },
}));

import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { revalidateProjectById } from '@/lib/revalidate-project';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const ID = '5b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const FROM = '11111111-1111-4111-8111-111111111111';
const TO = '22222222-2222-4222-8222-222222222222';
const post = (body: unknown, id = ID) =>
  POST(jsonRequest(`http://localhost/api/admin/plataforma/proyectos/${id}/mover`, body), { params: Promise.resolve({ id }) });

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

const PROJECT = { data: { id: ID, company_id: FROM } };
const DEST = { data: { id: TO, name: 'Acme', status: 'approved', max_projects: 3 } };

beforeEach(() => {
  pendientes.length = 0;
  vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'fran' } as never);
  vi.mocked(revalidateProjectById).mockClear();
});

describe('POST /api/admin/plataforma/proyectos/[id]/mover', () => {
  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = setup([]);
    expect((await post({ companyId: TO })).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('id de proyecto inválido: 404', async () => {
    const supabase = setup([]);
    expect((await post({ companyId: TO }, 'nope')).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('companyId que no es uuid: 400', async () => {
    const supabase = setup([]);
    expect((await post({ companyId: 'x' })).status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('proyecto inexistente: 404', async () => {
    setup([{ data: null }]);
    expect((await post({ companyId: TO })).status).toBe(404);
  });

  it('empresa inexistente: 404', async () => {
    setup([PROJECT, { data: null }]);
    expect((await post({ companyId: TO })).status).toBe(404);
  });

  it('empresa bloqueada: 409', async () => {
    const supabase = setup([PROJECT, { data: { ...DEST.data, status: 'blocked' } }]);
    const res = await post({ companyId: TO });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('No se puede pasar un proyecto a una empresa bloqueada.');
    expect(supabase.from).toHaveBeenCalledTimes(2);
  });

  it('ya es de esa empresa: 409 y no escribe', async () => {
    const supabase = setup([{ data: { id: ID, company_id: TO } }, DEST]);
    expect((await post({ companyId: TO })).status).toBe(409);
    expect(supabase.from).toHaveBeenCalledTimes(2);
  });

  it('feliz: un solo update de company_id, cuenta los de destino, revalida y devuelve los números', async () => {
    const supabase = setup([PROJECT, DEST, { error: null }, { count: 4 }]);
    const res = await post({ companyId: TO });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ companyId: TO, companyName: 'Acme', projectCount: 4, maxProjects: 3 });
    const upd = supabase.from.mock.results[2].value;
    expect(upd.update).toHaveBeenCalledWith({ company_id: TO });
    expect(upd.eq).toHaveBeenCalledWith('id', ID);
    await Promise.all(pendientes);
    expect(revalidateProjectById).toHaveBeenCalledWith(ID);
  });

  it('error al contar el destino: el movimiento ya se hizo, 200 con projectCount null', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([PROJECT, DEST, { error: null }, { count: null, error: { message: 'boom' } }]);
    const res = await post({ companyId: TO });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ companyId: TO, companyName: 'Acme', projectCount: null, maxProjects: 3 });
    await Promise.all(pendientes);
    expect(revalidateProjectById).toHaveBeenCalledWith(ID);
    spy.mockRestore();
  });

  it('error del update: 500 y no revalida', async () => {
    setup([PROJECT, DEST, { error: { message: 'boom' } }]);
    expect((await post({ companyId: TO })).status).toBe(500);
    await Promise.all(pendientes);
    expect(revalidateProjectById).not.toHaveBeenCalled();
  });
});

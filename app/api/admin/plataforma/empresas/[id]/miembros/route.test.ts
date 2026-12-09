import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn(), findUserByEmail: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
const pendientes: Promise<unknown>[] = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => { pendientes.push(Promise.resolve().then(fn)); },
}));

import { requirePlatformAdmin, findUserByEmail } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendEmail } from '@/lib/email';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const C = '2f0c6f0e-6f8e-4a53-9a43-0d6c3f0f0a11';
const OLD = '3f0c6f0e-6f8e-4a53-9a43-0d6c3f0f0a22';
const post = (body: unknown, id = C) =>
  POST(jsonRequest(`http://localhost/api/admin/plataforma/empresas/${id}/miembros`, body), { params: Promise.resolve({ id }) });

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}
const company = { data: { id: C, name: 'Acme' } };
const callOf = (supabase: ReturnType<typeof mockSupabase>, i: number) => supabase.from.mock.results[i].value;

describe('POST /api/admin/plataforma/empresas/[id]/miembros', () => {
  beforeEach(() => {
    pendientes.length = 0;
    vi.mocked(sendEmail).mockClear();
    vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'admin' } as never);
    vi.mocked(findUserByEmail).mockReset().mockResolvedValue({ id: 'u1', email: 'ana@acme.com' });
  });

  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = setup([]);
    expect((await post({ email: 'ana@acme.com', role: 'editor' })).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('mail o rol inválidos: 400', async () => {
    const supabase = setup([]);
    expect((await post({ email: 'nope', role: 'editor' })).status).toBe(400);
    expect((await post({ email: 'ana@acme.com', role: 'dueño' })).status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('empresa inexistente: 404', async () => {
    setup([{ data: null }]);
    expect((await post({ email: 'ana@acme.com', role: 'editor' })).status).toBe(404);
  });

  it('sin cuenta: crea la invitación (mail en minúsculas) y manda el mail', async () => {
    vi.mocked(findUserByEmail).mockResolvedValue(null);
    const supabase = setup([company, { error: null }]);
    const res = await post({ email: ' Leo@Acme.com ', role: 'gestor' });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ result: 'invited' });
    expect(callOf(supabase, 1).insert).toHaveBeenCalledWith({ company_id: C, email: 'leo@acme.com', role: 'gestor', invited_by: 'admin' });
    await Promise.all(pendientes);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'leo@acme.com' }));
  });

  it('sin cuenta y ya invitada: 409', async () => {
    vi.mocked(findUserByEmail).mockResolvedValue(null);
    setup([company, { error: { code: '23505' } }]);
    expect((await post({ email: 'leo@acme.com', role: 'editor' })).status).toBe(409);
  });

  it('con cuenta y sin empresa: entra directo con el rol elegido', async () => {
    const supabase = setup([company, { data: null }, { error: null }, { error: null }]);
    const res = await post({ email: 'ana@acme.com', role: 'administrador' });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ result: 'added' });
    expect(callOf(supabase, 2).insert).toHaveBeenCalledWith({ company_id: C, user_id: 'u1', role: 'administrador' });
    await Promise.all(pendientes);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'ana@acme.com' }));
  });

  it('ya es de esa empresa: 409', async () => {
    setup([company, { data: { company_id: C } }, { data: [{ user_id: 'u1', role: 'editor' }] }, { count: 3 }, { data: { name: 'Acme' } }]);
    expect((await post({ email: 'ana@acme.com', role: 'editor' })).status).toBe(409);
  });

  it('en otra empresa sin confirmar: 409 con needsMove y el nombre de la otra, sin escribir', async () => {
    const supabase = setup([
      company,
      { data: { company_id: OLD } },
      { data: [{ user_id: 'u1', role: 'editor' }, { user_id: 'u2', role: 'administrador' }] },
      { count: 2 },
      { data: { name: 'Vieja' } },
    ]);
    const res = await post({ email: 'ana@acme.com', role: 'editor' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ needsMove: true, fromCompany: 'Vieja' });
    expect(supabase.from).toHaveBeenCalledTimes(5);
  });

  it('en otra empresa con move: cambia su fila de empresa y rol, sin borrar la anterior', async () => {
    const supabase = setup([
      company,
      { data: { company_id: OLD } },
      { data: [{ user_id: 'u1', role: 'editor' }, { user_id: 'u2', role: 'administrador' }] },
      { count: 2 },
      { data: { name: 'Vieja' } },
      { data: [{ user_id: 'u1' }] },
      { error: null },
    ]);
    const res = await post({ email: 'ana@acme.com', role: 'gestor', move: true });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ result: 'moved' });
    const update = callOf(supabase, 5);
    expect(update.update).toHaveBeenCalledWith({ company_id: C, role: 'gestor' });
    expect(update.eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(update.eq).toHaveBeenCalledWith('company_id', OLD);
    expect(supabase.from).toHaveBeenCalledTimes(7); // sin delete de companies
  });

  it('única persona de una empresa sin proyectos: la mueve y borra la empresa vacía', async () => {
    const supabase = setup([
      company,
      { data: { company_id: OLD } },
      { data: [{ user_id: 'u1', role: 'administrador' }] },
      { count: 0 },
      { data: { name: 'Pedido' } },
      { data: [{ user_id: 'u1' }] },
      { error: null }, // delete companies
      { error: null }, // invitaciones
    ]);
    expect((await post({ email: 'ana@acme.com', role: 'editor', move: true })).status).toBe(201);
    expect(supabase.from.mock.calls[6][0]).toBe('companies');
    expect(callOf(supabase, 6).delete).toHaveBeenCalled();
    expect(callOf(supabase, 6).eq).toHaveBeenCalledWith('id', OLD);
  });

  it('única administradora con más gente: 409 aunque confirme', async () => {
    const supabase = setup([
      company,
      { data: { company_id: OLD } },
      { data: [{ user_id: 'u1', role: 'administrador' }, { user_id: 'u2', role: 'editor' }] },
      { count: 0 },
      { data: { name: 'Vieja' } },
    ]);
    const res = await post({ email: 'ana@acme.com', role: 'editor', move: true });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('única persona administradora de Vieja');
    expect(supabase.from).toHaveBeenCalledTimes(5);
  });

  it('única persona de una empresa con proyectos: 409 aunque confirme', async () => {
    setup([company, { data: { company_id: OLD } }, { data: [{ user_id: 'u1', role: 'administrador' }] }, { count: 2 }, { data: { name: 'Vieja' } }]);
    const res = await post({ email: 'ana@acme.com', role: 'editor', move: true });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('2 proyectos');
  });

  it('si la búsqueda de la cuenta falla: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(findUserByEmail).mockRejectedValue(new Error('boom'));
    setup([company]);
    expect((await post({ email: 'ana@acme.com', role: 'editor' })).status).toBe(500);
    spy.mockRestore();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn(), emailsOfUsers: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
const pendientes: Promise<unknown>[] = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => { pendientes.push(Promise.resolve().then(fn)); },
}));

import { requirePlatformAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendEmail } from '@/lib/email';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { PATCH } from './route';

const ID = '11111111-1111-4111-8111-111111111111';
const ctx = { params: Promise.resolve({ id: ID }) };
const req = (body: unknown) => jsonRequest(`http://localhost/api/admin/plataforma/empresas/${ID}`, body, { method: 'PATCH' });
const company = (status: string) => ({ data: { id: ID, name: 'Acme <b>', status, requested_by: 'u1' } });

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}
const updateArg = (supabase: ReturnType<typeof setup>, call = 1) =>
  supabase.from.mock.results[call].value.update.mock.calls[0][0];

describe('PATCH /api/admin/plataforma/empresas/[id]', () => {
  beforeEach(() => {
    pendientes.length = 0;
    vi.mocked(sendEmail).mockClear();
    vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'admin' } as never);
    vi.mocked(emailsOfUsers).mockReset().mockResolvedValue(new Map([['u1', 'ana@acme.com']]));
  });

  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = setup([]);
    expect((await PATCH(req({ action: 'block' }), ctx)).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('approve con cupo negativo, decimal o ausente: 400', async () => {
    setup([]);
    expect((await PATCH(req({ action: 'approve', maxProjects: -1 }), ctx)).status).toBe(400);
    expect((await PATCH(req({ action: 'approve', maxProjects: 1.5 }), ctx)).status).toBe(400);
    expect((await PATCH(req({ action: 'approve' }), ctx)).status).toBe(400);
  });

  it('acción desconocida: 400', async () => {
    setup([]);
    expect((await PATCH(req({ action: 'explotar' }), ctx)).status).toBe(400);
  });

  it('empresa inexistente: 404', async () => {
    setup([{ data: null }]);
    expect((await PATCH(req({ action: 'block' }), ctx)).status).toBe(404);
  });

  it('approve desde pending: update con status approved y mail al solicitante', async () => {
    const supabase = setup([company('pending'), { error: null }]);
    const res = await PATCH(req({ action: 'approve', maxProjects: 4 }), ctx);
    expect(res.status).toBe(200);
    expect(updateArg(supabase)).toMatchObject({ status: 'approved', max_projects: 4, approved_by: 'admin' });
    expect(updateArg(supabase).approved_at).toEqual(expect.any(String));
    await Promise.all(pendientes);
    const mail = vi.mocked(sendEmail).mock.calls[0][0];
    expect(mail.to).toBe('ana@acme.com');
    expect(mail.subject).toBe('Tu empresa ya tiene acceso a Atrium');
    expect(mail.html).toContain('/admin/proyectos');
    expect(mail.html).not.toContain('<b>');
  });

  it('approve sobre una ya aprobada: actualiza el cupo y no manda mail', async () => {
    const supabase = setup([company('approved'), { error: null }]);
    expect((await PATCH(req({ action: 'approve', maxProjects: 7 }), ctx)).status).toBe(200);
    expect(updateArg(supabase)).toEqual({ max_projects: 7 });
    await Promise.all(pendientes);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('approve sobre una bloqueada: 409 sin tocar la empresa ni mandar mail (para eso está unblock)', async () => {
    const supabase = setup([company('blocked')]);
    const res = await PATCH(req({ action: 'approve', maxProjects: 3 }), ctx);
    expect(res.status).toBe(409);
    expect(supabase.from).toHaveBeenCalledTimes(1);
    await Promise.all(pendientes);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('block: status blocked, desde cualquier estado', async () => {
    const supabase = setup([company('pending'), { error: null }]);
    expect((await PATCH(req({ action: 'block' }), ctx)).status).toBe(200);
    expect(updateArg(supabase)).toEqual({ status: 'blocked' });
  });

  it('unblock desde blocked vuelve a approved; desde otro estado, 409', async () => {
    const supabase = setup([company('blocked'), { error: null }]);
    expect((await PATCH(req({ action: 'unblock' }), ctx)).status).toBe(200);
    expect(updateArg(supabase)).toEqual({ status: 'approved' });

    setup([company('pending')]);
    expect((await PATCH(req({ action: 'unblock' }), ctx)).status).toBe(409);
  });

  it('setQuota valida el entero y actualiza max_projects', async () => {
    setup([]);
    expect((await PATCH(req({ action: 'setQuota', maxProjects: 2.5 }), ctx)).status).toBe(400);
    const supabase = setup([company('approved'), { error: null }]);
    expect((await PATCH(req({ action: 'setQuota', maxProjects: 0 }), ctx)).status).toBe(200);
    expect(updateArg(supabase)).toEqual({ max_projects: 0 });
  });

  it('rename: nombre vacío 400, válido actualiza name', async () => {
    setup([]);
    expect((await PATCH(req({ action: 'rename', name: '   ' }), ctx)).status).toBe(400);
    const supabase = setup([company('approved'), { error: null }]);
    expect((await PATCH(req({ action: 'rename', name: ' Nueva ' }), ctx)).status).toBe(200);
    expect(updateArg(supabase)).toEqual({ name: 'Nueva' });
  });
});

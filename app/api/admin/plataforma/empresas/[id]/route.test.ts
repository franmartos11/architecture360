import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn(), emailsOfUsers: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/revalidate-project', () => ({ revalidateProjectBySlug: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
const pendientes: Promise<unknown>[] = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => { pendientes.push(Promise.resolve().then(fn)); },
}));

import { requirePlatformAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendEmail } from '@/lib/email';
import { revalidateProjectBySlug } from '@/lib/revalidate-project';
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

  it('unblock desde blocked (ex cliente aprobado) vuelve a approved; desde otro estado, 409', async () => {
    const supabase = setup([{ data: { id: ID, name: 'Acme', status: 'blocked', requested_by: 'u1', trial_ends_at: null, approved_at: '2026-01-01T00:00:00Z' } }, { error: null }]);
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

  describe('prueba de 30 días', () => {
    const trial = (trialEndsAt: string | null) => ({ data: { id: ID, name: 'Acme <b>', status: 'trial', requested_by: 'u1', trial_ends_at: trialEndsAt } });
    const DAY = 24 * 60 * 60 * 1000;

    it('convert en trial: aprueba con el cupo, resuelve el pedido, refresca los proyectos y manda el mail', async () => {
      vi.mocked(revalidateProjectBySlug).mockClear();
      const supabase = setup([
        trial(null),
        { data: [{ name: 'Acme <b>', requested_by: 'u1' }] }, // update de companies
        { data: null }, // pedido pasar_a_cliente pendiente
        { data: [{ slug: 'torre-uno' }, { slug: 'torre-dos' }] }, // proyectos
      ]);
      const res = await PATCH(req({ action: 'convert', maxProjects: 3 }), ctx);
      expect(res.status).toBe(200);
      expect(updateArg(supabase)).toMatchObject({ status: 'approved', max_projects: 3, approved_by: 'admin' });
      expect(updateArg(supabase)).not.toHaveProperty('trial_ends_at');
      expect(supabase.from.mock.results[1].value.eq).toHaveBeenCalledWith('status', 'trial');
      const req2 = supabase.from.mock.results[2].value;
      expect(supabase.from).toHaveBeenNthCalledWith(3, 'company_quota_requests');
      expect(req2.eq).toHaveBeenCalledWith('tipo', 'pasar_a_cliente');
      expect(revalidateProjectBySlug).toHaveBeenCalledWith('torre-uno');
      expect(revalidateProjectBySlug).toHaveBeenCalledWith('torre-dos');
      await Promise.all(pendientes);
      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(vi.mocked(sendEmail).mock.calls[0][0].to).toBe('ana@acme.com');
    });

    it('approve sobre una en prueba: igual que convert (aprobada, pedido resuelto, caché refrescada, un mail)', async () => {
      vi.mocked(revalidateProjectBySlug).mockClear();
      const supabase = setup([
        trial(null),
        { data: [{ name: 'Acme <b>', requested_by: 'u1' }] },
        { data: null },
        { data: [{ slug: 'torre-uno' }] },
      ]);
      const res = await PATCH(req({ action: 'approve', maxProjects: 2 }), ctx);
      expect(res.status).toBe(200);
      expect(updateArg(supabase)).toMatchObject({ status: 'approved', max_projects: 2, approved_by: 'admin' });
      expect(supabase.from.mock.results[1].value.eq).toHaveBeenCalledWith('status', 'trial');
      expect(supabase.from).toHaveBeenNthCalledWith(3, 'company_quota_requests');
      expect(supabase.from.mock.results[2].value.eq).toHaveBeenCalledWith('tipo', 'pasar_a_cliente');
      expect(revalidateProjectBySlug).toHaveBeenCalledWith('torre-uno');
      await Promise.all(pendientes);
      expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it('convert fuera de trial: 409 sin tocar nada ni mandar mail; cupo 0: 400', async () => {
      const supabase = setup([company('approved')]);
      expect((await PATCH(req({ action: 'convert', maxProjects: 2 }), ctx)).status).toBe(409);
      expect(supabase.from).toHaveBeenCalledTimes(1);
      setup([]);
      expect((await PATCH(req({ action: 'convert', maxProjects: 0 }), ctx)).status).toBe(400);
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it('convert: si otro gesto la convirtió en el medio, 409 sin mail', async () => {
      setup([trial(null), { data: [] }]);
      expect((await PATCH(req({ action: 'convert', maxProjects: 2 }), ctx)).status).toBe(409);
      expect(pendientes).toHaveLength(0);
    });

    it('extendTrial suma los días al vencimiento si todavía no venció', async () => {
      const ends = new Date(Date.now() + 5 * DAY).toISOString();
      const supabase = setup([trial(ends), { data: [{ id: ID }] }, { error: null }]);
      expect((await PATCH(req({ action: 'extendTrial', days: 15 }), ctx)).status).toBe(200);
      expect(new Date(updateArg(supabase).trial_ends_at).getTime()).toBe(new Date(ends).getTime() + 15 * DAY);
    });

    it('extendTrial suma desde hoy si ya venció', async () => {
      const before = Date.now();
      const supabase = setup([trial(new Date(before - 40 * DAY).toISOString()), { data: [{ id: ID }] }, { error: null }]);
      expect((await PATCH(req({ action: 'extendTrial', days: 7 }), ctx)).status).toBe(200);
      const got = new Date(updateArg(supabase).trial_ends_at).getTime();
      expect(got).toBeGreaterThanOrEqual(before + 7 * DAY);
      expect(got).toBeLessThanOrEqual(Date.now() + 7 * DAY);
    });

    it('extendTrial con approved: 409; con días fuera de 7/15/30: 400', async () => {
      const supabase = setup([company('approved')]);
      expect((await PATCH(req({ action: 'extendTrial', days: 7 }), ctx)).status).toBe(409);
      expect(supabase.from).toHaveBeenCalledTimes(1);
      setup([]);
      expect((await PATCH(req({ action: 'extendTrial', days: 10 }), ctx)).status).toBe(400);
    });
      it('unblock de una prueba bloqueada (nunca aprobada): vuelve a trial con su mismo vencimiento', async () => {
      const ends = new Date(Date.now() + 5 * DAY).toISOString();
      const supabase = setup([{ data: { id: ID, name: 'Acme', status: 'blocked', requested_by: 'u1', trial_ends_at: ends, approved_at: null } }, { error: null }]);
      expect((await PATCH(req({ action: 'unblock' }), ctx)).status).toBe(200);
      expect(updateArg(supabase)).toEqual({ status: 'trial' });
    });

    it('unblock de un ex cliente que vino de una prueba (trial_ends_at y approved_at): vuelve a approved', async () => {
      const supabase = setup([{ data: { id: ID, name: 'Acme', status: 'blocked', requested_by: 'u1', trial_ends_at: '2026-01-01T00:00:00Z', approved_at: '2026-01-10T00:00:00Z' } }, { error: null }]);
      expect((await PATCH(req({ action: 'unblock' }), ctx)).status).toBe(200);
      expect(updateArg(supabase)).toEqual({ status: 'approved' });
    });

    it('block de una prueba: bloquea, despublica sus proyectos publicados y tira la caché de cada uno', async () => {
      vi.mocked(revalidateProjectBySlug).mockClear();
      const supabase = setup([trial(new Date(Date.now() + 5 * DAY).toISOString()), { error: null }, { data: [{ slug: 'torre-uno' }, { slug: 'torre-dos' }] }]);
      expect((await PATCH(req({ action: 'block' }), ctx)).status).toBe(200);
      expect(updateArg(supabase)).toEqual({ status: 'blocked' });
      expect(supabase.from).toHaveBeenNthCalledWith(3, 'projects');
      const proyectos = supabase.from.mock.results[2].value;
      expect(proyectos.update).toHaveBeenCalledWith({ published: false });
      expect(proyectos.eq).toHaveBeenCalledWith('company_id', ID);
      expect(proyectos.eq).toHaveBeenCalledWith('published', true);
      expect(revalidateProjectBySlug).toHaveBeenCalledWith('torre-uno');
      expect(revalidateProjectBySlug).toHaveBeenCalledWith('torre-dos');
    });

    it('block de una prueba: si despublicar falla, el bloqueo igual responde 200', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setup([trial(null), { error: null }, { error: { message: 'x' } }]);
      expect((await PATCH(req({ action: 'block' }), ctx)).status).toBe(200);
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });

    it('block de una aprobada: no toca los proyectos', async () => {
      const supabase = setup([company('approved'), { error: null }]);
      expect((await PATCH(req({ action: 'block' }), ctx)).status).toBe(200);
      expect(supabase.from).toHaveBeenCalledTimes(2);
    });

    it('extendTrial: el update es condicional a trial y borra los avisos enviados', async () => {
      const supabase = setup([trial(new Date(Date.now() + 2 * DAY).toISOString()), { data: [{ id: ID }] }, { error: null }]);
      expect((await PATCH(req({ action: 'extendTrial', days: 7 }), ctx)).status).toBe(200);
      const upd = supabase.from.mock.results[1].value;
      expect(upd.eq).toHaveBeenCalledWith('id', ID);
      expect(upd.eq).toHaveBeenCalledWith('status', 'trial');
      expect(supabase.from).toHaveBeenNthCalledWith(3, 'trial_notices');
      const avisos = supabase.from.mock.results[2].value;
      expect(avisos.delete).toHaveBeenCalled();
      expect(avisos.eq).toHaveBeenCalledWith('company_id', ID);
    });

    it('extendTrial: si en el medio dejó de estar en prueba (0 filas), 409 y no borra avisos', async () => {
      const supabase = setup([trial(null), { data: [] }]);
      expect((await PATCH(req({ action: 'extendTrial', days: 7 }), ctx)).status).toBe(409);
      expect(supabase.from).toHaveBeenCalledTimes(2);
    });

    it('approve de una prueba con cupo 0: 400 sin convertirla', async () => {
      const supabase = setup([trial(null)]);
      expect((await PATCH(req({ action: 'approve', maxProjects: 0 }), ctx)).status).toBe(400);
      expect(supabase.from).toHaveBeenCalledTimes(1);
    });

    it('convert de una prueba vencida: el mail avisa que los proyectos quedaron despublicados', async () => {
      setup([
        trial(new Date(Date.now() - 3 * DAY).toISOString()),
        { data: [{ name: 'Acme', requested_by: 'u1', trial_ends_at: new Date(Date.now() - 3 * DAY).toISOString() }] },
        { data: null },
        { data: [] },
      ]);
      expect((await PATCH(req({ action: 'convert', maxProjects: 2 }), ctx)).status).toBe(200);
      await Promise.all(pendientes);
      expect(vi.mocked(sendEmail).mock.calls[0][0].html).toContain('Tus proyectos quedaron despublicados: entrá al panel y publicalos de nuevo.');
    });

    it('convert de una prueba vigente: el mail no habla de despublicados', async () => {
      setup([
        trial(new Date(Date.now() + 3 * DAY).toISOString()),
        { data: [{ name: 'Acme', requested_by: 'u1', trial_ends_at: new Date(Date.now() + 3 * DAY).toISOString() }] },
        { data: null },
        { data: [] },
      ]);
      expect((await PATCH(req({ action: 'convert', maxProjects: 2 }), ctx)).status).toBe(200);
      await Promise.all(pendientes);
      expect(vi.mocked(sendEmail).mock.calls[0][0].html).not.toContain('despublicados');
    });
  });
});

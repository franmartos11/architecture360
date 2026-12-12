import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn(), emailsOfUsers: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/revalidate-project', () => ({ revalidateProjectBySlug: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/site-url', () => ({ siteUrl: () => 'https://atrium.test' }));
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

const ID = '5b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const patch = (body: unknown, id = ID) =>
  PATCH(jsonRequest(`http://localhost/api/admin/plataforma/pedidos-cupo/${id}`, body, { method: 'PATCH' }), { params: Promise.resolve({ id }) });

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

beforeEach(() => {
  pendientes.length = 0;
  vi.mocked(sendEmail).mockClear();
  vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'fran' } as never);
  vi.mocked(emailsOfUsers).mockReset().mockResolvedValue(new Map([['u1', 'ana@acme.com']]));
});

describe('PATCH /api/admin/plataforma/pedidos-cupo/[id]', () => {
  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = setup([]);
    expect((await patch({ action: 'approve' })).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('acción inválida o id inválido: 400 / 404', async () => {
    const supabase = setup([]);
    expect((await patch({ action: 'borrar' })).status).toBe(400);
    expect((await patch({}) ).status).toBe(400);
    expect((await patch({ action: 'approve' }, 'x')).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('descartar: update condicional a pendiente', async () => {
    const supabase = setup([{ data: [{ id: ID }] }]);
    const res = await patch({ action: 'dismiss' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'dismissed' });
    const q = supabase.from.mock.results[0].value;
    expect(supabase.from).toHaveBeenCalledWith('company_quota_requests');
    expect(q.update).toHaveBeenCalledWith({ status: 'dismissed', resolved_at: expect.any(String) });
    expect(q.eq).toHaveBeenCalledWith('id', ID);
    expect(q.eq).toHaveBeenCalledWith('status', 'pending');
    expect(q.select).toHaveBeenCalledWith('id');
    expect(supabase.from).toHaveBeenCalledTimes(1);
    expect(pendientes).toHaveLength(0);
  });

  it('descartar un pedido ya resuelto: 409', async () => {
    setup([{ data: [] }]);
    const res = await patch({ action: 'dismiss' });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Ese pedido ya se resolvió.');
  });

  it('aprobar: marca approved, sube el cupo a max(actual, pedido) y avisa a quien pidió', async () => {
    const supabase = setup([
      { data: [{ id: ID, company_id: 'c1', requested_by: 'u1', requested_max: 6 }] }, // update de la solicitud
      { data: { id: 'c1', name: 'Acme <SA>', max_projects: 3 } }, // empresa
      { data: null }, // update de companies
    ]);
    const res = await patch({ action: 'approve' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'approved', maxProjects: 6 });

    const reqQ = supabase.from.mock.results[0].value;
    expect(reqQ.update).toHaveBeenCalledWith({ status: 'approved', resolved_at: expect.any(String) });
    expect(reqQ.eq).toHaveBeenCalledWith('status', 'pending');
    expect(supabase.from).toHaveBeenNthCalledWith(2, 'companies');
    const upd = supabase.from.mock.results[2].value;
    expect(upd.update).toHaveBeenCalledWith({ max_projects: 6 });
    expect(upd.eq).toHaveBeenCalledWith('id', 'c1');

    await Promise.all(pendientes);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = vi.mocked(sendEmail).mock.calls[0][0];
    expect(mail.to).toBe('ana@acme.com');
    expect(mail.html).toContain('Ya podés crear hasta 6 proyectos');
    expect(mail.html).toContain('Acme &lt;SA&gt;');
    expect(mail.html).toContain('https://atrium.test/admin/proyectos');
  });

  it('aprobar nunca baja el cupo', async () => {
    const supabase = setup([
      { data: [{ id: ID, company_id: 'c1', requested_by: 'u1', requested_max: 4 }] },
      { data: { id: 'c1', name: 'Acme', max_projects: 10 } },
      { data: null },
    ]);
    const res = await patch({ action: 'approve' });
    expect(await res.json()).toEqual({ status: 'approved', maxProjects: 10 });
    expect(supabase.from.mock.results[2].value.update).toHaveBeenCalledWith({ max_projects: 10 });
    await Promise.all(pendientes);
    expect(vi.mocked(sendEmail).mock.calls[0][0].html).toContain('hasta 10 proyectos');
  });

  it('doble aprobación: 409, no toca companies ni manda mail', async () => {
    const supabase = setup([{ data: [] }]);
    const res = await patch({ action: 'approve' });
    expect(res.status).toBe(409);
    expect(supabase.from).toHaveBeenCalledTimes(1);
    expect(pendientes).toHaveLength(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  const approved = { data: [{ id: ID, company_id: 'c1', requested_by: 'u1', requested_max: 6 }] };
  const company = { data: { id: 'c1', name: 'Acme', max_projects: 3 } };

  it('si falla el update de companies: 500, el pedido vuelve a pendiente y no hay mail', async () => {
    const supabase = setup([approved, company, { error: { message: 'boom' } }, { data: null }]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await patch({ action: 'approve' })).status).toBe(500);
    expect(supabase.from).toHaveBeenNthCalledWith(4, 'company_quota_requests');
    const q = supabase.from.mock.results[3].value;
    expect(q.update).toHaveBeenCalledWith({ status: 'pending', resolved_at: null });
    expect(q.eq).toHaveBeenCalledWith('id', ID);
    expect(q.eq).toHaveBeenCalledWith('status', 'approved');
    expect(pendientes).toHaveLength(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('si falla la lectura de la empresa o no existe: vuelve a pendiente', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const a = setup([approved, { error: { message: 'boom' } }, { data: null }]);
    expect((await patch({ action: 'approve' })).status).toBe(500);
    expect(a.from.mock.results[2].value.update).toHaveBeenCalledWith({ status: 'pending', resolved_at: null });
    const b = setup([approved, { data: null }, { data: null }]);
    expect((await patch({ action: 'approve' })).status).toBe(404);
    expect(b.from.mock.results[2].value.update).toHaveBeenCalledWith({ status: 'pending', resolved_at: null });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('si también falla el revert: sigue siendo 500, se loguea y no hay mail', async () => {
    setup([approved, company, { error: { message: 'boom' } }, { error: { message: 'revert boom' } }]);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await patch({ action: 'approve' })).status).toBe(500);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('pendiente'), ID, expect.anything());
    expect(pendientes).toHaveLength(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('error de la base al marcar: 500', async () => {
    setup([{ error: { message: 'boom' } }]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await patch({ action: 'approve' })).status).toBe(500);
  });

  describe('pedido de pasar a cliente', () => {
    const pasar = { data: [{ id: ID, company_id: 'c1', requested_by: 'u1', requested_max: 1, tipo: 'pasar_a_cliente' }] };

    it('aprobar convierte la empresa en cliente con el cupo elegido y manda el mail de acceso', async () => {
      const supabase = setup([
        pasar,
        { data: [{ name: 'Acme', requested_by: 'u1' }] }, // companies
        { data: null }, // pedidos pendientes de la empresa
        { data: [] }, // proyectos
      ]);
      const res = await patch({ action: 'approve', maxProjects: 4 });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: 'approved', maxProjects: 4 });
      expect(supabase.from).toHaveBeenNthCalledWith(2, 'companies');
      const upd = supabase.from.mock.results[1].value;
      expect(upd.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'approved', max_projects: 4, approved_by: 'fran' }));
      expect(upd.eq).toHaveBeenCalledWith('status', 'trial');
      await Promise.all(pendientes);
      expect(vi.mocked(sendEmail).mock.calls[0][0].subject).toBe('Tu empresa ya tiene acceso a Atrium');
    });

    it('sin cupo en el cuerpo: 1', async () => {
      const supabase = setup([pasar, { data: [{ name: 'Acme', requested_by: 'u1' }] }, { data: null }, { data: [] }]);
      const res = await patch({ action: 'approve' });
      expect(await res.json()).toEqual({ status: 'approved', maxProjects: 1 });
      expect(supabase.from.mock.results[1].value.update).toHaveBeenCalledWith(expect.objectContaining({ max_projects: 1 }));
    });

    it('si la empresa ya no está en prueba: 409 y el pedido vuelve a pendiente, sin mail', async () => {
      const supabase = setup([pasar, { data: [] }, { data: null }]);
      const res = await patch({ action: 'approve' });
      expect(res.status).toBe(409);
      expect(supabase.from.mock.results[2].value.update).toHaveBeenCalledWith({ status: 'pending', resolved_at: null });
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it('cupo 0 al aprobar: 400', async () => {
      setup([]);
      expect((await patch({ action: 'approve', maxProjects: 0 })).status).toBe(400);
    });
  });
});

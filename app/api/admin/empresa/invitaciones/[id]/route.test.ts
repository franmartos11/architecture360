import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireCompanyAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitOrRespond: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import { requireCompanyAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { DELETE, POST } from './route';
import { sendEmail } from '@/lib/email';

const ID = '2f0c6f0e-6f8e-4a53-9a43-0d6c3f0f0a11';
const company = { id: 'c1', name: 'Acme', status: 'approved' as const, maxProjects: 5, role: 'administrador' as const };
const call = (id = ID) => DELETE(new Request('http://localhost/x', { method: 'DELETE' }), { params: Promise.resolve({ id }) });

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

describe('DELETE /api/admin/empresa/invitaciones/[id]', () => {
  beforeEach(() => {
    vi.mocked(requireCompanyAdmin).mockReset().mockResolvedValue({ user: { id: 'u1' }, company } as never);
  });

  it('no administrador: 403', async () => {
    vi.mocked(requireCompanyAdmin).mockResolvedValue(null);
    expect((await call()).status).toBe(403);
  });

  it('id que no es uuid: 404', async () => {
    setup([]);
    expect((await call('abc')).status).toBe(404);
  });

  it('marca revoked solo si es de su empresa y está pendiente', async () => {
    const supabase = setup([{ data: { id: ID } }]);
    expect((await call()).status).toBe(200);
    const q = supabase.from.mock.results[0].value;
    expect(q.update.mock.calls[0][0]).toEqual({ status: 'revoked' });
    expect(q.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(q.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('invitación de otra empresa o ya resuelta: 404', async () => {
    setup([{ data: null }]);
    expect((await call()).status).toBe(404);
  });
});

describe('POST /api/admin/empresa/invitaciones/[id] (reenviar)', () => {
  const reenviar = (id = ID) => POST(new Request('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ id }) });
  beforeEach(() => {
    vi.mocked(requireCompanyAdmin).mockReset().mockResolvedValue({ user: { id: 'u1' }, company } as never);
    vi.mocked(sendEmail).mockReset().mockResolvedValue(undefined as never);
  });

  it('no administrador: 403', async () => {
    vi.mocked(requireCompanyAdmin).mockResolvedValue(null);
    expect((await reenviar()).status).toBe(403);
  });

  it('manda el mismo mail a la invitación pendiente de la empresa', async () => {
    const supabase = setup([{ data: { id: ID, email: 'ana@x.com', role: 'gestor' } }]);
    const res = await reenviar();
    expect(res.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'ana@x.com', subject: 'Te invitaron a Acme en Atrium' }));
    const q = supabase.from.mock.results[0].value;
    expect(q.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(q.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('de otra empresa, ya aceptada o id mal formado: 404 sin mandar nada', async () => {
    setup([{ data: null }]);
    expect((await reenviar()).status).toBe(404);
    expect((await reenviar('x')).status).toBe(404);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('si el mail no sale, avisa (500)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(sendEmail).mockRejectedValue(new Error('smtp'));
    setup([{ data: { id: ID, email: 'ana@x.com', role: 'gestor' } }]);
    expect((await reenviar()).status).toBe(500);
  });
});


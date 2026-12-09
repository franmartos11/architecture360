import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireCompanyAdmin: vi.fn(), emailsOfUsers: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitOrRespond: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
const pendientes: Promise<unknown>[] = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => { pendientes.push(Promise.resolve().then(fn)); },
}));

import { requireCompanyAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendEmail } from '@/lib/email';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const company = { id: 'c1', name: 'Acme <b>', status: 'approved' as const, maxProjects: 5, role: 'administrador' as const };
const req = (body: unknown) => jsonRequest('http://localhost/api/admin/empresa/invitaciones', body);

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

describe('POST /api/admin/empresa/invitaciones', () => {
  beforeEach(() => {
    pendientes.length = 0;
    vi.mocked(sendEmail).mockClear();
    vi.mocked(requireCompanyAdmin).mockReset().mockResolvedValue({ user: { id: 'u1' }, company } as never);
    vi.mocked(emailsOfUsers).mockReset().mockResolvedValue(new Map([['u1', 'yo@acme.com']]));
  });

  it('editor (no administrador): 403 sin tocar la base', async () => {
    vi.mocked(requireCompanyAdmin).mockResolvedValue(null);
    const supabase = setup([]);
    expect((await POST(req({ email: 'a@b.com', role: 'editor' }))).status).toBe(403);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('mail inválido o rol inválido: 400', async () => {
    setup([]);
    expect((await POST(req({ email: 'nope', role: 'editor' }))).status).toBe(400);
    expect((await POST(req({ email: 'a@b.com', role: 'dueño' }))).status).toBe(400);
  });

  it('Ana@Mail.com se guarda en minúsculas, devuelve 201 y manda el mail con link a /admin/acceso', async () => {
    const supabase = setup([
      { data: [{ user_id: 'u1' }] }, // company_members
      { data: null }, // pendiente previa
      { error: null }, // insert
    ]);
    const res = await POST(req({ email: ' Ana@Mail.com ', role: 'gestor' }));
    expect(res.status).toBe(201);
    expect(supabase.from.mock.results[2].value.insert.mock.calls[0][0]).toEqual({
      company_id: 'c1', email: 'ana@mail.com', role: 'gestor', invited_by: 'u1',
    });
    await Promise.all(pendientes);
    const mail = vi.mocked(sendEmail).mock.calls[0][0];
    expect(mail.to).toBe('ana@mail.com');
    expect(mail.subject).toBe('Te invitaron a Acme <b> en Atrium');
    expect(mail.html).toContain('/admin/acceso');
    expect(mail.html).not.toContain('<b>');
  });

  it('ya hay una pendiente para ese mail: 409', async () => {
    const supabase = setup([{ data: [{ user_id: 'u1' }] }, { data: { id: 'i1' } }]);
    expect((await POST(req({ email: 'a@b.com', role: 'editor' }))).status).toBe(409);
    expect(supabase.from).toHaveBeenCalledTimes(2);
    await Promise.all(pendientes);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('el mail ya es miembro de esta empresa: 409', async () => {
    const supabase = setup([{ data: [{ user_id: 'u1' }] }]);
    const res = await POST(req({ email: 'YO@acme.com', role: 'editor' }));
    expect(res.status).toBe(409);
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it('carrera con el índice único (23505): 409 y no manda mail', async () => {
    setup([{ data: [{ user_id: 'u1' }] }, { data: null }, { error: { code: '23505' } }]);
    expect((await POST(req({ email: 'a@b.com', role: 'editor' }))).status).toBe(409);
    await Promise.all(pendientes);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

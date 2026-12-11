import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireCompanyAdmin: vi.fn() }));
vi.mock('@/lib/company/member-accounts', () => ({ loadMemberAccounts: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitOrRespond: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
const pendientes: Promise<unknown>[] = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => { pendientes.push(Promise.resolve().then(fn)); },
}));

import { requireCompanyAdmin } from '@/lib/company/server';
import { loadMemberAccounts } from '@/lib/company/member-accounts';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { NextResponse } from 'next/server';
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
    vi.mocked(loadMemberAccounts).mockReset().mockResolvedValue(new Map([['u1', { email: 'yo@acme.com', lastSignInAt: null }]]));
    vi.mocked(rateLimitOrRespond).mockReset().mockResolvedValue(null);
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
      { data: [] }, // pendientes previas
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
    const supabase = setup([{ data: [{ user_id: 'u1' }] }, { data: [{ email: 'a@b.com' }] }]);
    expect((await POST(req({ email: 'a@b.com', role: 'editor' }))).status).toBe(409);
    expect(supabase.from).toHaveBeenCalledTimes(2);
    await Promise.all(pendientes);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('el mail ya es miembro de esta empresa: 409', async () => {
    setup([{ data: [{ user_id: 'u1' }] }, { data: [] }]);
    const res = await POST(req({ email: 'YO@acme.com', role: 'editor' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Ese mail ya es miembro de la empresa.');
  });

  it('carrera con el índice único (23505): 409 y no manda mail', async () => {
    setup([{ data: [{ user_id: 'u1' }] }, { data: [] }, { error: { code: '23505' } }]);
    expect((await POST(req({ email: 'a@b.com', role: 'editor' }))).status).toBe(409);
    await Promise.all(pendientes);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  describe('varios mails', () => {
    it('invita a los nuevos y dice qué pasó con cada uno; un solo mail por invitado', async () => {
      const supabase = setup([
        { data: [{ user_id: 'u1' }] },
        { data: [{ email: 'ya@x.com' }] }, // pendiente
        { error: null }, { error: null }, // dos inserts
      ]);
      const res = await POST(req({ emails: ['Nuevo@x.com', 'yo@acme.com', 'ya@x.com', 'otro@x.com', 'nuevo@x.com'], role: 'gestor' }));
      expect(res.status).toBe(201);
      expect((await res.json()).resultados).toEqual([
        { email: 'nuevo@x.com', estado: 'invitada' },
        { email: 'yo@acme.com', estado: 'ya_miembro' },
        { email: 'ya@x.com', estado: 'ya_invitada' },
        { email: 'otro@x.com', estado: 'invitada' },
      ]);
      expect(supabase.from.mock.results[1].value.in).toHaveBeenCalledWith('email', ['nuevo@x.com', 'yo@acme.com', 'ya@x.com', 'otro@x.com']);
      await Promise.all(pendientes);
      expect(vi.mocked(sendEmail).mock.calls.map((c) => c[0].to)).toEqual(['nuevo@x.com', 'otro@x.com']);
    });

    it('se acaba el límite a mitad: invita a los primeros y marca el resto', async () => {
      vi.mocked(rateLimitOrRespond).mockResolvedValueOnce(null).mockResolvedValue(NextResponse.json({ error: 'muchas' }, { status: 429 }));
      setup([{ data: [{ user_id: 'u1' }] }, { data: [] }, { error: null }]);
      const res = await POST(req({ emails: ['a@x.com', 'b@x.com', 'c@x.com'], role: 'editor' }));
      expect(res.status).toBe(201);
      expect((await res.json()).resultados.map((r: { estado: string }) => r.estado)).toEqual(['invitada', 'limite', 'limite']);
    });

    it('límite antes de invitar a nadie: 429', async () => {
      vi.mocked(rateLimitOrRespond).mockResolvedValue(NextResponse.json({ error: 'muchas' }, { status: 429 }));
      setup([{ data: [{ user_id: 'u1' }] }, { data: [] }]);
      expect((await POST(req({ emails: ['a@x.com', 'b@x.com'], role: 'editor' }))).status).toBe(429);
    });

    it('ninguno se pudo invitar: 409 con el detalle', async () => {
      setup([{ data: [{ user_id: 'u1' }] }, { data: [{ email: 'ya@x.com' }] }]);
      const res = await POST(req({ emails: ['yo@acme.com', 'ya@x.com'], role: 'editor' }));
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error).toBe('Ninguno de esos mails se pudo invitar.');
      expect(body.resultados).toHaveLength(2);
    });

    it('más de 10, alguno inválido, o email y emails juntos: 400', async () => {
      setup([]);
      const once = Array.from({ length: 11 }, (_, i) => `p${i}@x.com`);
      expect((await POST(req({ emails: once, role: 'editor' }))).status).toBe(400);
      expect((await POST(req({ emails: ['a@x.com', 'nope'], role: 'editor' }))).status).toBe(400);
      expect((await POST(req({ email: 'a@x.com', emails: ['b@x.com'], role: 'editor' }))).status).toBe(400);
      expect((await POST(req({ emails: [], role: 'editor' }))).status).toBe(400);
    });
  });
});

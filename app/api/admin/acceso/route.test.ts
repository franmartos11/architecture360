import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/auth', () => ({ getRequestUser: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { getRequestUser } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, splitClients } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const call = () => GET();

describe('GET /api/admin/acceso', () => {
  beforeEach(() => {
    vi.mocked(getRequestUser)
      .mockReset()
      .mockResolvedValue({ id: 'u1', email: 'Juan@Gmail.com', email_confirmed_at: '2026-12-01T00:00:00Z' } as never);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(getRequestUser).mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it('si la RPC falla: 500 (no "none")', async () => {
    const { session, admin } = splitClients(mockSupabase({ rpc: [{ data: null, error: { message: 'boom' } }] }));
    vi.mocked(createClient).mockResolvedValue(session as never);
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect((await call()).status).toBe(500);
  });

  it('sin empresa: devuelve las invitaciones pendientes del mail en minúsculas', async () => {
    const shared = mockSupabase({
      rpc: [{ data: { state: 'none', company_id: null, role: null } }],
      results: [
        { data: [{ id: 'i1', company_id: 'c1', role: 'gestor' }], error: null }, // company_invitations (sesión)
        { data: [{ id: 'c1', name: 'Constructora Sur' }], error: null }, // companies (service role)
        { data: null, error: null }, // trial_codes (service role)
      ],
    });
    const { session, admin } = splitClients(shared);
    vi.mocked(createClient).mockResolvedValue(session as never);
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      state: 'none',
      company: null,
      invitations: [{ id: 'i1', companyName: 'Constructora Sur', role: 'gestor' }],
      trial: null,
    });
    const invChain = shared.from.mock.results[0].value;
    expect(invChain.eq).toHaveBeenCalledWith('email', 'juan@gmail.com');
    expect(invChain.eq).toHaveBeenCalledWith('status', 'pending');
    expect(admin.from).toHaveBeenCalledWith('companies');
  });

  it('con empresa: devuelve su nombre', async () => {
    const { session, admin } = splitClients(
      mockSupabase({
        rpc: [{ data: { state: 'pending', company_id: 'c9', role: 'administrador' } }],
        results: [
          { data: { name: 'Mi Empresa' }, error: null }, // companies (sesión)
          { data: [], error: null }, // company_invitations
        ],
      })
    );
    vi.mocked(createClient).mockResolvedValue(session as never);
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await (await call()).json()).toEqual({ state: 'pending', company: { name: 'Mi Empresa' }, invitations: [], trial: null });
  });

  it('estado desconocido devuelto por la RPC: 500 (no "none")', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { session, admin } = splitClients(mockSupabase({ rpc: [{ data: { state: 'raro', company_id: null, role: null } }] }));
    vi.mocked(createClient).mockResolvedValue(session as never);
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect((await call()).status).toBe(500);
    expect(session.from).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('mail sin confirmar: no devuelve invitaciones ni las busca', async () => {
    vi.mocked(getRequestUser).mockResolvedValue({ id: 'u1', email: 'juan@gmail.com', email_confirmed_at: null } as never);
    const { session, admin } = splitClients(
      mockSupabase({ rpc: [{ data: { state: 'none', company_id: null, role: null } }], results: [{ data: null, error: null }] })
    );
    vi.mocked(createClient).mockResolvedValue(session as never);
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: 'none', company: null, invitations: [], trial: null });
    expect(session.from).not.toHaveBeenCalledWith('company_invitations');
  });

  const soon = () => new Date(Date.now() + 10 * 60_000).toISOString();
  const noneWith = (results: { data: unknown; error?: unknown }[]) => {
    const { session, admin } = splitClients(
      mockSupabase({ rpc: [{ data: { state: 'none', company_id: null, role: null } }], results: [{ data: [], error: null }, ...results] })
    );
    vi.mocked(createClient).mockResolvedValue(session as never);
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    return admin;
  };

  it('con un código usado con resultado: devuelve trial.result', async () => {
    const expires_at = soon();
    const admin = noneWith([
      { data: { code: '123456', expires_at, used_at: '2026-12-12T10:00:00Z', result: 'numero_usado' } },
      { data: { numero: '549111' } },
    ]);
    const json = await (await call()).json();
    expect(json.trial).toEqual({
      code: '123456',
      expiresAt: expires_at,
      waLink: 'https://wa.me/549111?text=Mi%20c%C3%B3digo%20de%20Atrium%20es%20123456',
      result: 'numero_usado',
    });
    expect(admin.from).toHaveBeenCalledWith('trial_codes');
  });

  it('con un código vigente sin usar: result null', async () => {
    noneWith([{ data: { code: '123456', expires_at: soon(), used_at: null, result: null } }, { data: { numero: '549111' } }]);
    expect((await (await call()).json()).trial.result).toBeNull();
  });

  it('código vencido sin usar: trial null', async () => {
    noneWith([{ data: { code: '123456', expires_at: '2020-01-01T00:00:00Z', used_at: null, result: null } }]);
    expect((await (await call()).json()).trial).toBeNull();
  });
});

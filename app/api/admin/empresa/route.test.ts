import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({
  getMyCompany: vi.fn(),
  requireCompanyAdmin: vi.fn(),
  emailsOfUsers: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
// El reparto tiene sus propios tests (lib/company/reparto.test.ts).
vi.mock('@/lib/company/reparto', () => ({
  loadReparto: vi.fn(async () => null),
  faltaColumna: (e: { code?: string } | null) => e?.code === '42703' || e?.code === 'PGRST204',
}));
// El pedido de cupo pendiente se lee aparte (lib/company/quota-request.ts).
vi.mock('@/lib/company/quota-request', () => ({ loadPendingQuotaRequest: vi.fn(async () => null) }));
vi.mock('@/lib/company/cargas', () => ({ loadCargas: vi.fn(async () => ({})) }));

import { getMyCompany, requireCompanyAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET, PATCH } from './route';

const company = { id: 'c1', name: 'Acme', status: 'approved' as const, maxProjects: 5, role: 'administrador' as const };
const user = { id: 'u1', email: 'a@b.c' };

const getUserById = vi.fn();

function setup(results: MockResult[]) {
  // Sin company_member_accounts en la base: cae a una lectura de Auth por miembro (lib/company/member-accounts.test.ts prueba la función).
  const supabase = mockSupabase({ results, rpc: [{ data: null, error: { code: 'PGRST202', message: 'no' } }] });
  (supabase.auth as Record<string, unknown>).admin = { getUserById };
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

const patch = (body: unknown) => PATCH(jsonRequest('http://localhost/api/admin/empresa', body, { method: 'PATCH' }));

describe('GET /api/admin/empresa', () => {
  beforeEach(() => {
    vi.mocked(getMyCompany).mockReset().mockResolvedValue({ user, company } as never);
    vi.mocked(emailsOfUsers).mockReset().mockResolvedValue(new Map([['u1', 'a@b.c'], ['u2', 'x@y.z']]));
    // Una lectura de Auth por miembro: mail y último ingreso.
    const emails: Record<string, string> = { u1: 'a@b.c', u2: 'x@y.z' };
    getUserById.mockReset().mockImplementation(async (id: string) => ({ data: { user: { email: emails[id], last_sign_in_at: null } }, error: null }));
  });

  it('sin sesión: 401', async () => {
    vi.mocked(getMyCompany).mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
  });

  it('sin empresa: 404', async () => {
    vi.mocked(getMyCompany).mockResolvedValue({ user, company: null } as never);
    expect((await GET()).status).toBe(404);
  });

  it('administrador: empresa con cupo, miembros con perfil e invitaciones', async () => {
    const supabase = setup([
      { data: [{ user_id: 'u1', role: 'administrador' }, { user_id: 'u2', role: 'editor' }] },
      { data: [{ id: 'u1', handle: 'ana', display_name: 'Ana', avatar_image: 'a.png' }] },
      { count: 3 },
      { data: [{ id: 'i1', email: 'n@m.c', role: 'gestor', created_at: '2026-12-01' }] },
    ]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      company: { id: 'c1', name: 'Acme', status: 'approved', maxProjects: 5, projectCount: 3 },
      role: 'administrador',
      members: [
        { userId: 'u1', email: 'a@b.c', displayName: 'Ana', handle: 'ana', avatarImage: 'a.png', role: 'administrador', lastSignInAt: null },
        { userId: 'u2', email: 'x@y.z', displayName: null, handle: null, avatarImage: null, role: 'editor', lastSignInAt: null },
      ],
      invitations: [{ id: 'i1', email: 'n@m.c', role: 'gestor', createdAt: '2026-12-01', lastSentAt: null }],
      reparto: null,
      cargas: {},
      quotaRequest: null,
    });
    expect(supabase.from).toHaveBeenCalledTimes(4);
  });

  const twoMembers = (): MockResult[] => [
    { data: [{ user_id: 'u1', role: 'administrador' }, { user_id: 'u2', role: 'editor' }] },
    { data: [] },
    { count: 0 },
    { data: [] },
  ];

  it('último ingreso: viene de Auth por cada miembro', async () => {
    setup(twoMembers());
    getUserById.mockImplementation(async (id: string) => ({
      data: { user: { last_sign_in_at: id === 'u1' ? '2026-12-09T10:00:00Z' : null } },
      error: null,
    }));
    const body = await (await GET()).json();
    expect(body.members.map((m: { lastSignInAt: string | null }) => m.lastSignInAt)).toEqual(['2026-12-09T10:00:00Z', null]);
    expect(getUserById).toHaveBeenCalledTimes(2);
  });

  it('Auth falla (error o rechazo) en un miembro: null para ese y sin 500', async () => {
    setup(twoMembers());
    getUserById.mockImplementation(async (id: string) => {
      if (id === 'u1') throw new Error('boom');
      return { data: { user: null }, error: { message: 'x' } };
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members.map((m: { lastSignInAt: string | null }) => m.lastSignInAt)).toEqual([null, null]);
  });

  it('no administrador: invitaciones vacías sin consultarlas', async () => {
    vi.mocked(getMyCompany).mockResolvedValue({ user, company: { ...company, role: 'editor' } } as never);
    const supabase = setup([{ data: [{ user_id: 'u1', role: 'editor' }] }, { data: [] }, { count: 0 }]);
    const body = await (await GET()).json();
    expect(body.role).toBe('editor');
    expect(body.invitations).toEqual([]);
    expect(supabase.from).toHaveBeenCalledTimes(3);
  });
});

describe('PATCH /api/admin/empresa', () => {
  beforeEach(() => {
    vi.mocked(requireCompanyAdmin).mockReset().mockResolvedValue({ user, company } as never);
  });

  it('no administrador: 403', async () => {
    vi.mocked(requireCompanyAdmin).mockResolvedValue(null);
    const res = await patch({ name: 'Nuevo' });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Solo un administrador de la empresa puede hacer esto.');
  });

  it('nombre vacío: 400', async () => {
    setup([]);
    expect((await patch({ name: '  ' })).status).toBe(400);
  });

  it('renombra solo su empresa', async () => {
    const supabase = setup([{ error: null }]);
    expect((await patch({ name: ' Nuevo ' })).status).toBe(200);
    const q = supabase.from.mock.results[0].value;
    expect(q.update.mock.calls[0][0]).toEqual({ name: 'Nuevo' });
    expect(q.eq).toHaveBeenCalledWith('id', 'c1');
  });
});

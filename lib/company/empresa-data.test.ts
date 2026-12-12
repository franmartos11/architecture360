import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ emailsOfUsers: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
// El reparto tiene sus propios tests (lib/company/reparto.test.ts).
vi.mock('@/lib/company/reparto', () => ({
  loadReparto: vi.fn(async () => null),
  faltaColumna: (e: { code?: string } | null) => e?.code === '42703' || e?.code === 'PGRST204',
}));
// El pedido de cupo pendiente se lee aparte (lib/company/quota-request.ts).
vi.mock('@/lib/company/quota-request', () => ({ loadPendingQuotaRequest: vi.fn(async () => null) }));
vi.mock('@/lib/company/cargas', () => ({ loadCargas: vi.fn(async () => ({})) }));

import { emailsOfUsers, type MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { loadReparto } from '@/lib/company/reparto';
import { loadPendingQuotaRequest } from '@/lib/company/quota-request';
import { loadEmpresa } from './empresa-data';

const getUserById = vi.fn();
function setup(results: MockResult[]) {
  // Sin company_member_accounts en la base: cae a una lectura de Auth por miembro (lib/company/member-accounts.test.ts prueba la función).
  const admin = mockSupabase({ results, rpc: [{ data: null, error: { code: 'PGRST202', message: 'no' } }] });
  (admin.auth as Record<string, unknown>).admin = { getUserById };
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}
const company = { id: 'c1', name: 'Acme', status: 'approved', maxProjects: 5, role: 'administrador' } as MyCompany;

describe('loadEmpresa', () => {
  beforeEach(() => {
    vi.mocked(emailsOfUsers).mockReset().mockResolvedValue(new Map([['u1', 'a@b.c']]));
    getUserById.mockReset().mockResolvedValue({ data: { user: { email: 'a@b.c', last_sign_in_at: '2026-12-09T10:00:00Z' } }, error: null });
  });

  it('devuelve la ficha con lastSignInAt de Auth', async () => {
    setup([{ data: [{ user_id: 'u1', role: 'administrador' }] }, { data: [{ id: 'u1', handle: 'ana', display_name: 'Ana', avatar_image: null }] }, { count: 2 }, { data: [] }]);
    const d = await loadEmpresa(company);
    expect(d.company).toEqual({ id: 'c1', name: 'Acme', status: 'approved', maxProjects: 5, projectCount: 2 });
    expect(d.members[0]).toMatchObject({ userId: 'u1', email: 'a@b.c', displayName: 'Ana', lastSignInAt: '2026-12-09T10:00:00Z' });
  });

  it('una sola lectura de Auth por miembro: de ahí salen el mail y el último ingreso', async () => {
    setup([{ data: [{ user_id: 'u1', role: 'administrador' }, { user_id: 'u2', role: 'editor' }] }, { data: [] }, { count: 0 }, { data: [] }]);
    getUserById.mockImplementation(async (id: string) => ({ data: { user: { email: `${id}@acme.com`, last_sign_in_at: id === 'u1' ? '2026-12-09T10:00:00Z' : null } }, error: null }));
    const d = await loadEmpresa(company);
    expect(getUserById).toHaveBeenCalledTimes(2);
    expect(emailsOfUsers).not.toHaveBeenCalled();
    expect(d.members.map((m) => [m.email, m.lastSignInAt])).toEqual([['u1@acme.com', '2026-12-09T10:00:00Z'], ['u2@acme.com', null]]);
  });

  it('error de la base: tira ese error', async () => {
    setup([{ data: null, error: { message: 'boom' } }]);
    await expect(loadEmpresa(company)).rejects.toMatchObject({ message: 'boom' });
  });

  it('error al contar proyectos: tira ese error', async () => {
    setup([{ data: [{ user_id: 'u1', role: 'editor' }] }, { data: [] }, { error: { message: 'cuenta' } }]);
    await expect(loadEmpresa({ ...company, role: 'editor' })).rejects.toMatchObject({ message: 'cuenta' });
  });

  it('getUserById rechaza o da error: ese miembro queda sin mail ni último ingreso y no tira', async () => {
    setup([{ data: [{ user_id: 'u1', role: 'administrador' }, { user_id: 'u2', role: 'editor' }, { user_id: 'u3', role: 'editor' }] }, { data: [] }, { count: 0 }, { data: [] }]);
    getUserById.mockImplementation(async (id: string) => {
      if (id === 'u1') throw new Error('auth');
      if (id === 'u3') return { data: { user: null }, error: { message: 'no' } };
      return { data: { user: { email: 'b@acme.com', last_sign_in_at: '2026-12-09T10:00:00Z' } }, error: null };
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const d = await loadEmpresa(company);
    expect(d.members.map((m) => m.lastSignInAt)).toEqual([null, '2026-12-09T10:00:00Z', null]);
    expect(d.members.map((m) => m.email)).toEqual([null, 'b@acme.com', null]);
  });

  it('no administrador: no consulta invitaciones y devuelve []', async () => {
    const admin = setup([{ data: [{ user_id: 'u1', role: 'editor' }] }, { data: [] }, { count: 0 }]);
    const d = await loadEmpresa({ ...company, role: 'editor' });
    expect(d.invitations).toEqual([]);
    expect(admin.from.mock.calls.map((c) => c[0])).toEqual(['company_members', 'profiles', 'projects']);
  });

  it('los miembros se leen una vez, con las columnas del turno, y el reparto usa esos (sin volver a pedirlos)', async () => {
    const filas = [
      { user_id: 'u1', role: 'administrador', recibe_consultas: true, ultima_consulta_at: null, created_at: '2026-01-01' },
      { user_id: 'u2', role: 'editor', recibe_consultas: false, ultima_consulta_at: null, created_at: '2026-01-02' },
    ];
    const admin = setup([{ data: filas }, { data: [] }, { count: 0 }, { data: [] }]);
    await loadEmpresa(company);
    expect(admin.from.mock.calls.filter((c) => c[0] === 'company_members')).toHaveLength(1);
    expect(admin.from.mock.results[0].value.select).toHaveBeenCalledWith('user_id, role, recibe_consultas, ultima_consulta_at, created_at');
    expect(loadReparto).toHaveBeenCalledWith('c1', [filas[0]]);
  });

  it('sin las columnas del turno en la base: vuelve a leer sin ellas y no hay reparto', async () => {
    vi.mocked(loadReparto).mockClear();
    const admin = setup([{ data: null, error: { code: '42703', message: 'no existe' } }, { data: [{ user_id: 'u1', role: 'administrador' }] }, { data: [] }, { count: 0 }, { data: [] }]);
    const d = await loadEmpresa(company);
    expect(admin.from.mock.results[1].value.select).toHaveBeenCalledWith('user_id, role');
    expect(d.members).toHaveLength(1);
    expect(d.reparto).toBeNull();
    expect(loadReparto).not.toHaveBeenCalled();
  });

  it('el pedido de cupo pendiente viene con la ficha, solo para administradores de una empresa aprobada', async () => {
    const pedido = { id: 'q1', requestedMax: 7, note: null, createdAt: '2026-12-10T10:00:00Z' };
    vi.mocked(loadPendingQuotaRequest).mockClear().mockResolvedValueOnce(pedido);
    setup([{ data: [{ user_id: 'u1', role: 'administrador' }] }, { data: [] }, { count: 0 }, { data: [] }]);
    expect((await loadEmpresa(company)).quotaRequest).toEqual(pedido);
    expect(loadPendingQuotaRequest).toHaveBeenCalledWith('c1');

    vi.mocked(loadPendingQuotaRequest).mockClear();
    setup([{ data: [{ user_id: 'u1', role: 'gestor' }] }, { data: [] }, { count: 0 }]);
    expect((await loadEmpresa({ ...company, role: 'gestor' })).quotaRequest).toBeNull();
    setup([{ data: [{ user_id: 'u1', role: 'administrador' }] }, { data: [] }, { count: 0 }, { data: [] }]);
    expect((await loadEmpresa({ ...company, status: 'pending' })).quotaRequest).toBeNull();
    expect(loadPendingQuotaRequest).not.toHaveBeenCalled();
  });

  it('invitaciones con el último reenvío; sin esa columna en la base, vuelve a leer sin ella', async () => {
    let admin = setup([{ data: [{ user_id: 'u1', role: 'administrador' }] }, { data: [] }, { count: 0 },
      { data: [{ id: 'i1', email: 'n@m.c', role: 'gestor', created_at: '2026-12-01', last_sent_at: '2026-12-05' }] }]);
    expect((await loadEmpresa(company)).invitations).toEqual([{ id: 'i1', email: 'n@m.c', role: 'gestor', createdAt: '2026-12-01', lastSentAt: '2026-12-05' }]);
    expect(admin.from.mock.results[3].value.select).toHaveBeenCalledWith('id, email, role, created_at, last_sent_at');

    admin = setup([{ data: [{ user_id: 'u1', role: 'administrador' }] }, { data: [] }, { count: 0 },
      { data: null, error: { code: '42703', message: 'no existe' } }, { data: [{ id: 'i1', email: 'n@m.c', role: 'gestor', created_at: '2026-12-01' }] }]);
    expect((await loadEmpresa(company)).invitations).toEqual([{ id: 'i1', email: 'n@m.c', role: 'gestor', createdAt: '2026-12-01', lastSentAt: null }]);
    expect(admin.from.mock.results[4].value.select).toHaveBeenCalledWith('id, email, role, created_at');
    expect(admin.from.mock.results[4].value.eq).toHaveBeenCalledWith('company_id', 'c1');
  });

  it('todo se acota a la empresa: miembros, proyectos e invitaciones por company_id', async () => {
    const admin = setup([{ data: [{ user_id: 'u1', role: 'administrador' }] }, { data: [] }, { count: 0 }, { data: [] }]);
    await loadEmpresa(company);
    const byTable = (t: string) => admin.from.mock.results[admin.from.mock.calls.findIndex((c) => c[0] === t)].value;
    for (const t of ['company_members', 'projects', 'company_invitations']) {
      expect(byTable(t).eq).toHaveBeenCalledWith('company_id', 'c1');
    }
  });
});

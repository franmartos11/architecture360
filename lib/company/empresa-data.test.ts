import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ emailsOfUsers: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
// El reparto tiene sus propios tests (lib/company/reparto.test.ts).
vi.mock('@/lib/company/reparto', () => ({ loadReparto: vi.fn(async () => null) }));
vi.mock('@/lib/company/cargas', () => ({ loadCargas: vi.fn(async () => ({})) }));

import { emailsOfUsers, type MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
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

  it('todo se acota a la empresa: miembros, proyectos e invitaciones por company_id', async () => {
    const admin = setup([{ data: [{ user_id: 'u1', role: 'administrador' }] }, { data: [] }, { count: 0 }, { data: [] }]);
    await loadEmpresa(company);
    const byTable = (t: string) => admin.from.mock.results[admin.from.mock.calls.findIndex((c) => c[0] === t)].value;
    for (const t of ['company_members', 'projects', 'company_invitations']) {
      expect(byTable(t).eq).toHaveBeenCalledWith('company_id', 'c1');
    }
  });
});

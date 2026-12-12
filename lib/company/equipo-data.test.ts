import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import type { MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { loadEquipo } from './equipo-data';

const getUserById = vi.fn();
// Sin company_member_accounts en la base (rpc PGRST202): cae a una lectura de Auth por miembro.
const SIN_FUNCION: MockResult = { data: null, error: { code: 'PGRST202', message: 'no existe' } };
function setup(results: MockResult[], rpc: MockResult[] = [SIN_FUNCION]) {
  const admin = mockSupabase({ results, rpc });
  (admin.auth as Record<string, unknown>).admin = { getUserById };
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}
const company = (id: string) => ({ id, name: 'X', status: 'approved', maxProjects: 3, role: 'administrador' }) as MyCompany;

describe('loadEquipo', () => {
  beforeEach(() => {
    vi.mocked(createAdminClient).mockReset();
    getUserById.mockReset();
  });

  it('administradores y gestores con el nombre del perfil, o lo de antes de la @ si no tienen', async () => {
    setup([
      { data: [{ user_id: 'u1', role: 'administrador' }, { user_id: 'u4', role: 'gestor' }, { user_id: 'u3', role: 'editor' }] },
      { data: [{ id: 'u1', display_name: 'Ana', handle: 'ana' }] },
    ]);
    getUserById.mockResolvedValue({ data: { user: { email: 'beto@acme.com' } }, error: null });
    expect(await loadEquipo(company('c1'))).toEqual({
      members: [
        { userId: 'u1', name: 'Ana', role: 'administrador' },
        { userId: 'u4', name: 'beto', role: 'gestor' },
      ],
    });
  });

  it('sin nombre en el perfil: el mail sale de company_member_accounts, en una sola lectura', async () => {
    const admin = setup(
      [{ data: [{ user_id: 'u1', role: 'administrador' }, { user_id: 'u4', role: 'gestor' }] }, { data: [{ id: 'u1', display_name: 'Ana' }] }],
      [{ data: [{ user_id: 'u1', email: 'ana@acme.com', last_sign_in_at: null }, { user_id: 'u4', email: 'carla@acme.com', last_sign_in_at: null }] }],
    );
    expect((await loadEquipo(company('c1'))).members.map((m) => m.name)).toEqual(['Ana', 'carla']);
    expect(admin.rpc).toHaveBeenCalledWith('company_member_accounts', { p_company: 'c1' });
    expect(getUserById).not.toHaveBeenCalled();
  });

  it('modo soporte: el equipo de la empresa atendida', async () => {
    const admin = setup([{ data: [{ user_id: 'u9', role: 'gestor' }] }, { data: [{ id: 'u9', display_name: 'Caro' }] }]);
    expect(await loadEquipo(company('c-atendida'))).toEqual({ members: [{ userId: 'u9', name: 'Caro', role: 'gestor' }] });
    expect(admin.from.mock.results[0].value.eq).toHaveBeenCalledWith('company_id', 'c-atendida');
  });

  it('error de la base: tira', async () => {
    setup([{ data: null, error: { message: 'boom' } }]);
    await expect(loadEquipo(company('c1'))).rejects.toBeTruthy();
  });
});

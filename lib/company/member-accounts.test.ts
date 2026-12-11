import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { loadMemberAccounts } from './member-accounts';

const getUserById = vi.fn();
function setup(rpc: MockResult) {
  const admin = mockSupabase({ rpc: [rpc] });
  (admin.auth as Record<string, unknown>).admin = { getUserById };
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}

beforeEach(() => {
  getUserById.mockReset().mockImplementation(async (id: string) => ({ data: { user: { email: `${id}@auth.com`, last_sign_in_at: null } }, error: null }));
});

describe('loadMemberAccounts', () => {
  it('una sola lectura con company_member_accounts; sin pedir usuarios a Auth', async () => {
    const admin = setup({ data: [
      { user_id: 'u1', email: 'a@b.c', last_sign_in_at: '2026-12-09T10:00:00Z' },
      { user_id: 'u2', email: 'x@y.z', last_sign_in_at: null },
    ] });
    const m = await loadMemberAccounts('c1', ['u1', 'u2', 'u3']);
    expect(admin.rpc).toHaveBeenCalledWith('company_member_accounts', { p_company: 'c1' });
    expect(getUserById).not.toHaveBeenCalled();
    expect(Object.fromEntries(m)).toEqual({
      u1: { email: 'a@b.c', lastSignInAt: '2026-12-09T10:00:00Z' },
      u2: { email: 'x@y.z', lastSignInAt: null },
      u3: { email: null, lastSignInAt: null }, // no vino: sin mail
    });
  });

  it('la base todavía no tiene la función: cae a pedir cada usuario a Auth', async () => {
    setup({ data: null, error: { code: 'PGRST202', message: 'no' } });
    const m = await loadMemberAccounts('c1', ['u1', 'u2']);
    expect(getUserById).toHaveBeenCalledTimes(2);
    expect(m.get('u2')).toEqual({ email: 'u2@auth.com', lastSignInAt: null });
  });

  it('otro error: lo registra y también cae a Auth', async () => {
    setup({ data: null, error: { code: 'XX000', message: 'boom' } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const m = await loadMemberAccounts('c1', ['u1']);
    expect(m.get('u1')?.email).toBe('u1@auth.com');
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('sin miembros no consulta nada', async () => {
    const admin = setup({ data: [] });
    expect((await loadMemberAccounts('c1', [])).size).toBe(0);
    expect(admin.rpc).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const user = (n: number) => ({ id: `u${n}`, email: `u${n}@x.com`, created_at: '2026-12-01', last_sign_in_at: null });

function setup(pages: unknown[][], results: MockResult[]) {
  const base = mockSupabase({ results });
  const listUsers = vi.fn();
  pages.forEach((users) => listUsers.mockResolvedValueOnce({ data: { users }, error: null }));
  vi.mocked(createAdminClient).mockReturnValue({ ...base, auth: { admin: { listUsers } } } as never);
  return { base, listUsers };
}

describe('GET /api/admin/plataforma/personas', () => {
  beforeEach(() => {
    vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'admin' } as never);
  });

  it('sin admin global: 404', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    setup([], []);
    expect((await GET()).status).toBe(404);
  });

  it('pagina hasta una página incompleta y arma nombre y empresa', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => user(i));
    const { listUsers } = setup([full, [user(1000)]], [
      { data: [{ id: 'u0', display_name: 'Cero' }] }, // profiles
      { data: [{ user_id: 'u0', role: 'gestor', company_id: 'c1' }] }, // company_members
      { data: [{ id: 'c1', name: 'Acme' }] }, // companies
    ]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(listUsers).toHaveBeenCalledTimes(2);
    expect(listUsers).toHaveBeenNthCalledWith(2, { page: 2, perPage: 1000 });
    const { people } = await res.json();
    expect(people).toHaveLength(1001);
    expect(people[0]).toEqual({
      id: 'u0', email: 'u0@x.com', displayName: 'Cero', createdAt: '2026-12-01', lastSignInAt: null,
      company: { id: 'c1', name: 'Acme', role: 'gestor' },
    });
    expect(people[1]).toMatchObject({ displayName: null, company: null });
  });
});

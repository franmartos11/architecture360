import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn(), emailsOfUsers: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requirePlatformAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

describe('GET /api/admin/plataforma/conflictos', () => {
  beforeEach(() => {
    vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'admin' } as never);
    vi.mocked(emailsOfUsers).mockReset().mockResolvedValue(new Map([['u1', 'ana@x.com']]));
  });

  it('sin admin global: 404', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase() as never);
    expect((await GET()).status).toBe(404);
  });

  it('devuelve cada conflicto con mail, proyecto y empresa', async () => {
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({
      results: [
        { data: [{ user_id: 'u1', project_id: 'p1', company_id: 'c1', previous_role: 'owner', created_at: '2026-12-02' }] },
        { data: [{ id: 'p1', name: 'Torre Sol' }] },
        { data: [{ id: 'c1', name: 'Acme' }] },
      ],
    }) as never);
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).conflicts).toEqual([
      { userId: 'u1', email: 'ana@x.com', projectId: 'p1', projectName: 'Torre Sol', companyId: 'c1', companyName: 'Acme', previousRole: 'owner', createdAt: '2026-12-02' },
    ]);
  });
});

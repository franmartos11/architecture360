import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireCompanyAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requireCompanyAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { DELETE } from './route';

const ID = '2f0c6f0e-6f8e-4a53-9a43-0d6c3f0f0a11';
const company = { id: 'c1', name: 'Acme', status: 'approved' as const, maxProjects: 5, role: 'administrador' as const };
const call = (id = ID) => DELETE(new Request('http://localhost/x', { method: 'DELETE' }), { params: Promise.resolve({ id }) });

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

describe('DELETE /api/admin/empresa/invitaciones/[id]', () => {
  beforeEach(() => {
    vi.mocked(requireCompanyAdmin).mockReset().mockResolvedValue({ user: { id: 'u1' }, company } as never);
  });

  it('no administrador: 403', async () => {
    vi.mocked(requireCompanyAdmin).mockResolvedValue(null);
    expect((await call()).status).toBe(403);
  });

  it('id que no es uuid: 404', async () => {
    setup([]);
    expect((await call('abc')).status).toBe(404);
  });

  it('marca revoked solo si es de su empresa y está pendiente', async () => {
    const supabase = setup([{ data: { id: ID } }]);
    expect((await call()).status).toBe(200);
    const q = supabase.from.mock.results[0].value;
    expect(q.update.mock.calls[0][0]).toEqual({ status: 'revoked' });
    expect(q.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(q.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('invitación de otra empresa o ya resuelta: 404', async () => {
    setup([{ data: null }]);
    expect((await call()).status).toBe(404);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { DELETE } from './route';

const I1 = '2f0c6f0e-6f8e-4a53-9a43-0d6c3f0f0a11';
const del = (id: string) =>
  DELETE(new Request(`http://localhost/api/admin/plataforma/invitaciones/${id}`, { method: 'DELETE' }), { params: Promise.resolve({ id }) });

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

describe('DELETE /api/admin/plataforma/invitaciones/[id]', () => {
  beforeEach(() => {
    vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'admin' } as never);
  });

  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = setup([]);
    expect((await del(I1)).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('id que no es uuid: 404', async () => {
    const supabase = setup([]);
    expect((await del('nope')).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('marca la invitación pendiente como revocada', async () => {
    const supabase = setup([{ data: [{ id: I1 }] }]);
    expect((await del(I1)).status).toBe(200);
    const chain = supabase.from.mock.results[0].value;
    expect(supabase.from).toHaveBeenCalledWith('company_invitations');
    expect(chain.update).toHaveBeenCalledWith({ status: 'revoked' });
    expect(chain.eq).toHaveBeenCalledWith('id', I1);
    expect(chain.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('ya no estaba pendiente: 404', async () => {
    setup([{ data: [] }]);
    expect((await del(I1)).status).toBe(404);
  });
});

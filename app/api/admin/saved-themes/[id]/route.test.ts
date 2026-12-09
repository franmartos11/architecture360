import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-admin', () => ({ requireAdminUser: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/company/server', () => ({ getMyCompany: vi.fn() }));

import { requireAdminUser } from '@/lib/supabase/require-admin';
import { createClient } from '@/lib/supabase/server';
import { getMyCompany } from '@/lib/company/server';
import { mockSupabase, jsonRequest } from '@/lib/test-helpers/supabase-mock';
import { DELETE } from './route';

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe('DELETE /api/admin/saved-themes/[id]', () => {
  beforeEach(() => {
    vi.mocked(requireAdminUser).mockReset();
    vi.mocked(createClient).mockReset();
    vi.mocked(getMyCompany).mockReset();
    vi.mocked(getMyCompany).mockResolvedValue({ user: { id: 'user-1' }, company: null } as never);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue(null as never);
    const res = await DELETE(jsonRequest('http://localhost/api/admin/saved-themes/x'), params('x'));
    expect(res.status).toBe(401);
  });

  it('elimina correctamente, filtrando por owner_id: 200', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [{ error: null }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await DELETE(jsonRequest('http://localhost/api/admin/saved-themes/x'), params('x'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('error de la base: 500', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [{ error: { message: 'delete failed' } }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await DELETE(jsonRequest('http://localhost/api/admin/saved-themes/x'), params('x'));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('No se pudo completar la operación. Probá de nuevo en un rato.'); // no filtra el mensaje de la base
  });

  it('con empresa: lo de la empresa y lo propio sin company_id (legacy)', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    vi.mocked(getMyCompany).mockResolvedValue({ user: { id: 'user-1' }, company: { id: 'c1' } } as never);
    const supabase = mockSupabase({ results: [{ error: null }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    await DELETE(jsonRequest('http://localhost/api/admin/saved-themes/x'), params('x'));
    const query = supabase.from.mock.results[0].value;
    // Lo de la empresa, más lo propio de antes de migrar (sin company_id).
    expect(query.or).toHaveBeenCalledWith('company_id.eq.c1,and(company_id.is.null,owner_id.eq.user-1)');
    expect(query.eq).not.toHaveBeenCalledWith('owner_id', 'user-1');
  });
});

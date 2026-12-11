import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({ requireProjectAccess: vi.fn(), resolveRequestedProjectId: vi.fn() }));

import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const get = () => GET(new Request('http://localhost/api/admin/leads/exportar?projectId=p1'));

describe('GET /api/admin/leads/exportar', () => {
  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockReset();
    vi.mocked(resolveRequestedProjectId).mockReset().mockResolvedValue('p1');
  });

  it('sin acceso de gestor: 401', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect(requireProjectAccess).toHaveBeenCalledWith('p1', expect.objectContaining({ minRole: 'gestor' }));
  });

  it('todos los leads no descartados, como CSV para descargar, con el canal por su nombre', async () => {
    const supabase = mockSupabase({ results: [
      { data: [{ id: 'l1', name: 'Ana', email: null, phone: null, unit_name: null, method: null, source: 'sitio', ref: 'remax', status: 'nuevo', message: null, created_at: '2026-12-09T13:00:00Z' }] },
      { data: [{ slug: 'remax', name: 'RE/MAX' }] },
    ] });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase } as never);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/csv');
    expect(res.headers.get('Content-Disposition')).toContain('leads.csv');
    const text = await res.text();
    expect(text).toContain('Ana,,,,,sitio,RE/MAX,Nuevo');
    const q = supabase.from.mock.results[0].value;
    expect(q.is).toHaveBeenCalledWith('discarded_at', null);
    expect(q.range).toHaveBeenCalledWith(0, 999);
  });
});

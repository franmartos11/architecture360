import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const req = (qs = '') => new Request(`http://localhost/api/admin/plataforma/uso-ia${qs}`);

beforeEach(() => {
  vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'fran' } as never);
});

describe('GET /api/admin/plataforma/uso-ia', () => {
  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const admin = mockSupabase();
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect((await GET(req('?month=2026-12'))).status).toBe(404);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('mes inválido: 400', async () => {
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase() as never);
    expect((await GET(req('?month=2026-13'))).status).toBe(400);
  });

  it('suma el mes y filtra por rango en hora Argentina', async () => {
    const admin = mockSupabase({
      results: [
        { data: [{ project_id: 'p1', origen: 'respuesta', modelo: 'claude-haiku-5-5', input_tokens: 1_000_000, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 }] },
        { data: [{ id: 'p1', name: 'Uno', company_id: 'c1' }] },
        { data: [{ id: 'c1', name: 'Alfa' }] },
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await GET(req('?month=2026-12'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.month).toBe('2026-12');
    expect(body.responses).toBe(1);
    expect(body.totalUsd).toBeCloseTo(0.1, 6);
    expect(body.companies[0]).toMatchObject({ id: 'c1', name: 'Alfa', responses: 1 });

    const usage = admin.from.mock.results[0].value;
    expect(admin.from.mock.calls[0][0]).toBe('wa_uso_ia');
    expect(usage.gte).toHaveBeenCalledWith('created_at', '2026-12-01T03:00:00.000Z');
    expect(usage.lt).toHaveBeenCalledWith('created_at', '2027-01-01T03:00:00.000Z');
  });

  it('error de la base: 500', async () => {
    const admin = mockSupabase({ results: [{ error: { message: 'boom' } }, { data: [] }, { data: [] }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect((await GET(req('?month=2026-12'))).status).toBe(500);
  });
});

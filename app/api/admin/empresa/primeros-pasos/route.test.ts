import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ getWorkingCompany: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { getWorkingCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { DELETE } from './route';

type Working = Awaited<ReturnType<typeof getWorkingCompany>>;
const working = (over: { role?: string; status?: string; support?: unknown } = {}) =>
  ({
    user: { id: 'u1' },
    company: { id: 'c1', status: over.status ?? 'trial', role: over.role ?? 'administrador' },
    support: over.support ?? null,
  }) as unknown as Working;

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

beforeEach(() => {
  vi.mocked(getWorkingCompany).mockReset().mockResolvedValue(working());
});

describe('DELETE /api/admin/empresa/primeros-pasos', () => {
  it('sin sesión: 401', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(null);
    expect((await DELETE()).status).toBe(401);
  });

  it('gestor: 403 y no toca la base', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ role: 'gestor' }));
    const supabase = setup([]);
    expect((await DELETE()).status).toBe(403);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('en modo soporte: 403 y no toca la base', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ support: { id: 's1' } }));
    const supabase = setup([]);
    expect((await DELETE()).status).toBe(403);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('empresa pendiente: 403', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ status: 'pending' }));
    setup([]);
    expect((await DELETE()).status).toBe(403);
  });

  it('administrador: guarda onboarding_hidden_at de su empresa', async () => {
    const supabase = setup([{ error: null }]);
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(supabase.from).toHaveBeenCalledWith('companies');
    const q = supabase.from.mock.results[0].value;
    const valores = q.update.mock.calls[0][0];
    expect(Object.keys(valores)).toEqual(['onboarding_hidden_at']);
    expect(Number.isNaN(Date.parse(valores.onboarding_hidden_at))).toBe(false);
    expect(q.eq).toHaveBeenCalledWith('id', 'c1');
  });

  it('error de la base: 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ error: { message: 'boom' } }]);
    expect((await DELETE()).status).toBe(500);
  });
});

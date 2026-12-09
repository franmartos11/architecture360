import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';

let getPortfolioByHandle: (handle: string) => Promise<{ projects: { slug: string }[] } | undefined>;
let currentCompanyIdOf: (sb: never, userId: string) => Promise<string | null>;

beforeAll(async () => {
  const repo = await import('./profile-repository');
  getPortfolioByHandle = repo.getPortfolioByHandle as never;
  currentCompanyIdOf = repo.currentCompanyIdOf as never;
});

const PERFIL = {
  id: 'user-1', handle: 'ana', display_name: 'Ana', account_type: 'person', created_at: '2026-01-01',
  availability: 'open', specialties: [], languages: [], skills: [], experiences: [], education: [], certifications: [], awards: [],
};

function adminConEmpresa(companyId: string | null) {
  vi.mocked(createAdminClient).mockReturnValue(
    mockSupabase({ results: [{ data: companyId ? { company_id: companyId } : null }] }) as never,
  );
}

describe('currentCompanyIdOf', () => {
  beforeEach(() => vi.mocked(createAdminClient).mockReset());

  it('devuelve la empresa de la persona (lectura con service role)', async () => {
    adminConEmpresa('c1');
    expect(await currentCompanyIdOf({} as never, 'user-1')).toBe('c1');
  });

  it('sin empresa: null', async () => {
    adminConEmpresa(null);
    expect(await currentCompanyIdOf({} as never, 'user-1')).toBeNull();
  });
});

describe('getPortfolioByHandle: proyectos por empresa actual', () => {
  beforeEach(() => {
    vi.mocked(createClient).mockReset();
    vi.mocked(createAdminClient).mockReset();
  });

  it('con empresa: filtra projects por owner_id y company_id', async () => {
    adminConEmpresa('c1');
    const supabase = mockSupabase({
      results: [
        { data: PERFIL },
        { data: [{ id: 'p1', slug: 'torre', name: 'Torre', project_type: 'edificio' }] },
        { data: [] }, // colaboraciones
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const portfolio = await getPortfolioByHandle('ana');
    expect(portfolio?.projects.map(p => p.slug)).toEqual(['torre']);
    const query = supabase.from.mock.results[1].value;
    expect(query.eq).toHaveBeenCalledWith('owner_id', 'user-1');
    expect(query.eq).toHaveBeenCalledWith('company_id', 'c1');
  });

  it('quien dejó la empresa o no tiene ninguna: no consulta projects y la lista queda vacía', async () => {
    adminConEmpresa(null);
    const supabase = mockSupabase({
      results: [
        { data: PERFIL },
        { data: [] }, // colaboraciones (la 2ª llamada ya no es projects)
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const portfolio = await getPortfolioByHandle('ana-sin-empresa');
    expect(portfolio?.projects).toEqual([]);
    expect(supabase.from.mock.calls.map(c => c[0])).not.toContain('projects');
  });
});

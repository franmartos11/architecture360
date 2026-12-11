import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ companyProjects: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

import { companyProjects, type MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { loadTablero } from './tablero-data';

const company = { id: 'c1', name: 'Acme', status: 'approved', maxProjects: 8, role: 'administrador' } as MyCompany;
const P1 = { id: 'p1', name: 'Torre I', slug: 'torre-i', published: true };
const unit = (project: string, status: string, price: number) => ({ floors: { buildings: { project_id: project } }, status, price, currency: 'USD' });

// leads período, sin contactar, más viejas, vencidas, total, visitas próximas, lista, semana, realizadas, unidades
const queue = (units: MockResult): MockResult[] => [
  { data: [{ project_id: 'p1', status: 'nuevo' }] }, { data: [{ project_id: 'p1' }] }, { data: [] }, { data: [] }, { count: 0 },
  { data: [] }, { data: [] }, { data: [] }, { count: 0 }, units,
];

function setup(results: MockResult[], rpc: MockResult[] = [{ data: { visitors: 10 } }]) {
  const admin = mockSupabase({ results });
  const session = mockSupabase({ rpc });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  vi.mocked(createClient).mockResolvedValue(session as never);
  return { admin, session };
}

describe('loadTablero', () => {
  beforeEach(() => {
    vi.mocked(companyProjects).mockReset().mockResolvedValue([P1]);
  });

  it('devuelve la forma del tablero con los números de la empresa', async () => {
    const { session } = setup(queue({ data: [unit('p1', 'sold', 100), unit('p1', 'available', 90)] }));
    const data = await loadTablero(company, { range: '7', project: null });
    expect(data).toMatchObject({
      range: '7',
      company: { name: 'Acme', maxProjects: 8, projectCount: 1 },
      attention: [], attentionTotal: 0, upcoming: [], weekVisits: [],
      inventory: { total: 2, sold: 1, available: 1 },
    });
    expect(data!.totals).toMatchObject({ leads: 1, uncontacted: 1, visitors: 10, units: { total: 2, sold: 1 } });
    expect(data!.week.days).toHaveLength(7);
    expect(session.rpc).toHaveBeenCalledWith('site_metrics_summary', expect.objectContaining({ p_project_id: 'p1' }));
  });

  it('las unidades salen en una sola consulta con join interno, sin pasar antes por floors ni buildings', async () => {
    const { admin } = setup(queue({ data: [unit('p1', 'sold', 1)] }));
    await loadTablero(company, { range: '30', project: null });
    const tables = admin.from.mock.calls.map((c) => c[0]);
    expect(tables).not.toContain('floors');
    expect(tables).not.toContain('buildings');
    expect(tables.filter((t) => t === 'units')).toHaveLength(1);
    const q = admin.from.mock.results[tables.indexOf('units')].value;
    expect(q.select).toHaveBeenCalledWith(expect.stringContaining('floors!inner(buildings!inner(project_id))'));
    expect(q.in).toHaveBeenCalledWith('floors.buildings.project_id', ['p1']);
  });

  it('acepta floors y buildings como arreglos (forma alternativa de PostgREST)', async () => {
    const arr = (project: string, status: string) => ({ floors: [{ buildings: [{ project_id: project }] }], status, price: 1, currency: 'USD' });
    setup(queue({ data: [arr('p1', 'sold'), arr('p1', 'available')] }));
    const data = await loadTablero(company, { range: '30', project: null });
    expect(data!.totals.units).toMatchObject({ total: 2, sold: 1, available: 1 });
  });

  it('project de otra empresa: null sin consultar nada más', async () => {
    const { admin } = setup([]);
    expect(await loadTablero(company, { range: '30', project: 'ajeno' })).toBeNull();
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('project propio filtra el inventario pero no los totales', async () => {
    vi.mocked(companyProjects).mockResolvedValue([P1, { ...P1, id: 'p2', name: 'B' }]);
    setup(queue({ data: [unit('p1', 'sold', 10), unit('p2', 'available', 5), unit('p2', 'available', 5)] }), [{ data: { visitors: 1 } }, { data: { visitors: 1 } }]);
    const data = await loadTablero(company, { range: '30', project: 'p2' });
    expect(data!.inventory).toMatchObject({ total: 2, sold: 0, available: 2 });
    expect(data!.totals.units.total).toBe(3);
  });

  it('empresa sin proyectos: todo en cero', async () => {
    vi.mocked(companyProjects).mockResolvedValue([]);
    setup([]);
    const data = await loadTablero(company, { range: '30', project: null });
    expect(data!.projects).toEqual([]);
    expect(data!.attentionTotal).toBe(0);
  });

  it('error de la base: lo tira', async () => {
    setup([{ data: null, error: { message: 'boom' } }, ...queue({ data: [] }).slice(1)]);
    await expect(loadTablero(company, { range: '30', project: null })).rejects.toBeTruthy();
  });
});

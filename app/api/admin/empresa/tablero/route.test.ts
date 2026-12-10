import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ getWorkingCompany: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

import { getWorkingCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const company = (role: string, status = 'approved') => ({
  user: { id: 'u1' },
  company: { id: 'c1', name: 'Acme', status, maxProjects: 8, role },
});
const get = (range = '30') => GET(new Request(`http://localhost/api/admin/empresa/tablero?range=${range}`));

function setup(results: MockResult[], rpc: MockResult[] = []) {
  const admin = mockSupabase({ results });
  const session = mockSupabase({ rpc });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  vi.mocked(createClient).mockResolvedValue(session as never);
  return { admin, session };
}

describe('GET /api/admin/empresa/tablero', () => {
  beforeEach(() => {
    vi.mocked(getWorkingCompany).mockReset().mockResolvedValue(company('administrador') as never);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(null);
    expect((await get()).status).toBe(401);
  });

  it('editor, sin empresa o empresa no aprobada: 403 sin tocar la base', async () => {
    const { admin } = setup([]);
    vi.mocked(getWorkingCompany).mockResolvedValue(company('editor') as never);
    expect((await get()).status).toBe(403);
    vi.mocked(getWorkingCompany).mockResolvedValue({ user: { id: 'u1' }, company: null } as never);
    expect((await get()).status).toBe(403);
    vi.mocked(getWorkingCompany).mockResolvedValue(company('administrador', 'blocked') as never);
    expect((await get()).status).toBe(403);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('modo soporte en una empresa bloqueada: muestra su tablero', async () => {
    const { admin } = setup([{ data: [] }]);
    vi.mocked(getWorkingCompany).mockResolvedValue({ ...company('administrador', 'blocked'), support: { id: 's1' } } as never);
    const res = await get();
    expect(res.status).toBe(200);
    expect(admin.from.mock.results[0].value.eq).toHaveBeenCalledWith('company_id', 'c1');
  });

  it('empresa sin proyectos: todo en cero', async () => {
    setup([{ data: [] }]);
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.company).toEqual({ name: 'Acme', maxProjects: 8, projectCount: 0 });
    expect(body.totals.leads).toBe(0);
    expect(body.projects).toEqual([]);
    expect(body.attention).toEqual([]);
  });

  it('gestor: suma consultas, visitas, visitantes y unidades de los proyectos de su empresa', async () => {
    const { admin, session } = setup(
      [
        { data: [{ id: 'p1', name: 'Torre I', slug: 'torre-i', published: true }] }, // projects
        { data: [{ project_id: 'p1', status: 'nuevo' }, { project_id: 'p1', status: 'cerrado' }] }, // leads del período
        { data: [{ project_id: 'p1' }] }, // sin contactar
        { data: [{ id: 'l1', project_id: 'p1', name: 'Juan', unit_name: '3B', source: 'sitio', created_at: '2026-12-09T10:00:00Z' }] }, // para atender
        { data: [{ project_id: 'p1' }] }, // visitas próximas
        { data: [{ id: 'v1', project_id: 'p1', nombre: 'Ana', inicio: '2026-12-10T14:00:00Z', estado: 'confirmada' }] }, // lista
        { count: 2 }, // realizadas
        { data: [{ id: 'b1', project_id: 'p1' }] }, // buildings
        { data: [{ id: 'f1', building_id: 'b1' }] }, // floors
        { data: [{ floor_id: 'f1', status: 'sold', price: 100, currency: 'USD' }, { floor_id: 'f1', status: 'available', price: 90, currency: 'USD' }] }, // units
      ],
      [{ data: { visitors: 40 } }],
    );
    vi.mocked(getWorkingCompany).mockResolvedValue(company('gestor') as never);

    const res = await get('7');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.range).toBe('7');
    expect(body.totals).toMatchObject({ leads: 2, uncontacted: 1, upcomingVisits: 1, visitsDone: 2, visitors: 40, units: { total: 2, sold: 1, available: 1, reserved: 0 } });
    expect(body.totals.soldValue).toEqual([{ currency: 'USD', amount: 100 }]);
    expect(body.funnel).toEqual({ nuevo: 1, contactado: 0, negociacion: 0, cerrado: 1 });
    expect(body.attention).toEqual([{ id: 'l1', projectId: 'p1', projectName: 'Torre I', name: 'Juan', unitName: '3B', source: 'sitio', createdAt: '2026-12-09T10:00:00Z' }]);
    expect(body.upcoming).toEqual([{ id: 'v1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', start: '2026-12-10T14:00:00Z', status: 'confirmada' }]);
    expect(body.projects[0]).toMatchObject({ id: 'p1', visitors: 40, leads: 2, uncontacted: 1, upcomingVisits: 1, unitsSold: 1, unitsTotal: 2 });

    // Proyectos acotados a la empresa de quien pide; visitantes con la sesión.
    expect(admin.from.mock.results[0].value.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(admin.from.mock.results[1].value.in).toHaveBeenCalledWith('project_id', ['p1']);
    expect(session.rpc).toHaveBeenCalledWith('site_metrics_summary', expect.objectContaining({ p_project_id: 'p1' }));
  });

  it('error de la base: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: null, error: { message: 'boom' } }]);
    expect((await get()).status).toBe(500);
    spy.mockRestore();
  });
});

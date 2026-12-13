import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', async (orig) => ({ ...(await orig<typeof import('@/lib/company/server')>()), requireSalesCompany: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
// El equipo (nombres para el tiempo de respuesta) tiene sus propios tests.
vi.mock('@/lib/company/equipo-data', () => ({ loadEquipo: vi.fn(async () => ({ members: [] })) }));

import { NextResponse } from 'next/server';
import { requireSalesCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const company = (role: string, status = 'approved', support: unknown = null) => ({
  working: { user: { id: 'u1' }, company: { id: 'c1', name: 'Acme', status, maxProjects: 8, role }, support },
});
const denied = (status: number) => ({ response: NextResponse.json({ error: 'x' }, { status }) });
const get = (range = '30', extra = '') => GET(new Request(`http://localhost/api/admin/empresa/tablero?range=${range}${extra}`));

// Sin las funciones de conteo de la base (visitantes, conteos, tiempos): cuenta bajando las
// filas, que se piden después de lo de hoy y del período anterior. Las funciones tienen sus
// tests en lib/company/tablero-data.test.ts.
const sin = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
function setup(results: MockResult[], rpc: MockResult[] = [], adminRpc: MockResult[] = [sin, sin, sin]) {
  const admin = mockSupabase({ results, rpc: adminRpc });
  const session = mockSupabase({ rpc });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  vi.mocked(createClient).mockResolvedValue(session as never);
  return { admin, session };
}

describe('GET /api/admin/empresa/tablero', () => {
  beforeEach(() => {
    vi.mocked(requireSalesCompany).mockReset().mockResolvedValue(company('administrador') as never);
  });

  it('sin acceso: devuelve la respuesta de requireSalesCompany sin tocar la base', async () => {
    const { admin } = setup([]);
    vi.mocked(requireSalesCompany).mockResolvedValue(denied(401) as never);
    expect((await get()).status).toBe(401);
    vi.mocked(requireSalesCompany).mockResolvedValue(denied(403) as never);
    expect((await get()).status).toBe(403);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('modo soporte en una empresa bloqueada: muestra su tablero', async () => {
    const { admin } = setup([{ data: [] }]);
    vi.mocked(requireSalesCompany).mockResolvedValue(company('administrador', 'blocked', { id: 's1' }) as never);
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
        { data: [{ id: 'l1', project_id: 'p1', name: 'Juan', unit_name: '3B', source: 'sitio', phone: '+54 9 11 5555-1234', email: 'j@x.com', created_at: '2026-12-09T10:00:00Z', assigned_to: 'user-9', next_step: 'Llamar', next_step_at: '2026-12-09' }] }, // sin responder, las más viejas
        { data: [{ id: 'l1', project_id: 'p1', name: 'Juan', unit_name: '3B', source: 'sitio', phone: '+54 9 11 5555-1234', email: 'j@x.com', created_at: '2026-12-09T10:00:00Z', assigned_to: 'user-9', next_step: 'Llamar', next_step_at: '2026-12-09' }] }, // próximo paso vencido
        { count: 1 }, { count: 0 }, // con el paso vencido y para hoy
        { data: [{ id: 'v1', project_id: 'p1', nombre: 'Ana', inicio: '2026-12-30T14:00:00Z', fin: '2026-12-30T15:00:00Z', estado: 'confirmada' }] }, // más adelante
        { data: [{ id: 'v2', project_id: 'p1', nombre: 'Beto', inicio: '2026-12-11T14:00:00Z', fin: '2026-12-11T15:00:00Z', estado: 'agendada' }] }, // de la semana
        { count: 2 }, // realizadas
        { data: [] }, { count: 0 }, // visitas por cerrar
        { count: 0 }, { count: 0 }, // período anterior: consultas y ventas cerradas
        { data: [{ project_id: 'p1', status: 'nuevo' }, { project_id: 'p1', status: 'cerrado' }] }, // leads del período
        { data: [{ project_id: 'p1' }] }, // sin contactar
        { data: [{ project_id: 'p1' }] }, // visitas próximas
        { data: [{ floors: { buildings: { project_id: 'p1' } }, status: 'sold' }, { floors: { buildings: { project_id: 'p1' } }, status: 'available' }] }, // units (join interno)
        { data: [] }, // cambios de etapa (tiempo de respuesta)
      ],
      [{ data: { visitors: 40 } }],
    );
    vi.mocked(requireSalesCompany).mockResolvedValue(company('gestor') as never);

    const res = await get('7');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.range).toBe('7');
    // Sin el inventario ni la conversión: ya no se muestran.
    expect(body.totals).toEqual({ leads: 2, uncontacted: 1, upcomingVisits: 1, visitsDone: 2, visitors: 40, fromSite: 0 });
    expect(body.funnel.map((f: { key: string; count: number; pct: number }) => [f.key, f.count, f.pct])).toEqual([
      ['leads', 2, 100], ['contacted', 1, 50], ['negotiation', 1, 50], ['closed', 1, 50],
    ]);
    expect(body.visitorsFailed).toEqual([]);
    expect(body.attention).toEqual([
      expect.objectContaining({ id: 'l1', projectId: 'p1', projectName: 'Torre I', name: 'Juan', unitName: '3B', source: 'sitio', phone: '+54 9 11 5555-1234', email: 'j@x.com', createdAt: '2026-12-09T10:00:00Z', ageDays: expect.any(Number), assignedTo: 'user-9', nextStep: 'Llamar', nextStepAt: '2026-12-09' }),
    ]);
    expect(body.weekVisits).toEqual([{ id: 'v2', projectId: 'p1', projectName: 'Torre I', name: 'Beto', start: '2026-12-11T14:00:00Z', end: '2026-12-11T15:00:00Z', status: 'agendada' }]);
    expect(body.week.days).toHaveLength(7);
    expect(body.inventory).toBeUndefined();
    expect(body.origenes).toEqual(expect.any(Array));
    expect(body.later).toEqual([{ id: 'v1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', start: '2026-12-30T14:00:00Z', end: '2026-12-30T15:00:00Z', status: 'confirmada' }]);
    expect(body.projects[0]).toMatchObject({ id: 'p1', visitors: 40, leads: 2, uncontacted: 1, upcomingVisits: 1, unitsSold: 1, unitsTotal: 2 });

    // Proyectos acotados a la empresa de quien pide; visitantes con la sesión.
    expect(admin.from.mock.results[0].value.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(admin.from.mock.results[12].value.in).toHaveBeenCalledWith('project_id', ['p1']);
    // Las descartadas no cuentan: ni para hacer, ni en el período, ni sin contactar.
    for (const i of [1, 2, 3, 4, 12, 13]) expect(admin.from.mock.results[i].value.is).toHaveBeenCalledWith('discarded_at', null);
    // Para hacer: las más viejas sin responder…
    const oldest = admin.from.mock.results[1].value;
    expect(oldest.eq).toHaveBeenCalledWith('status', 'nuevo');
    expect(oldest.order).toHaveBeenCalledWith('created_at', { ascending: true });
    expect(oldest.limit).toHaveBeenCalledWith(8);
    // …y las del próximo paso para hoy (hora Argentina) o antes, la más vencida primero.
    const overdue = admin.from.mock.results[2].value;
    expect(overdue.lte).toHaveBeenCalledWith('next_step_at', body.week.today);
    expect(overdue.order).toHaveBeenCalledWith('next_step_at', { ascending: true });
    expect(overdue.limit).toHaveBeenCalledWith(8);
    // Vencidos y para hoy: head counts con los filtros de Consultas.
    const vencidos = admin.from.mock.results[3].value;
    expect(vencidos.select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
    expect(vencidos.lt).toHaveBeenCalledWith('next_step_at', body.week.today);
    expect(admin.from.mock.results[4].value.eq).toHaveBeenCalledWith('next_step_at', body.week.today);
    // La misma consulta en las dos listas aparece una vez.
    expect(body.attention).toHaveLength(1);
    expect(body.pasos).toEqual({ vencidos: 1, paraHoy: 0 });
    expect(session.rpc).toHaveBeenCalledWith('site_metrics_summary', expect.objectContaining({ p_project_id: 'p1' }));
  });

  it('para hacer: con 8 sin responder más viejas, la del próximo paso vencido igual aparece', async () => {
    const row = (id: string, extra: Record<string, unknown> = {}) => ({
      id, project_id: 'p1', name: id, unit_name: null, source: 'sitio', phone: null, email: null, created_at: '2026-11-01T10:00:00Z',
      assigned_to: null, next_step: null, next_step_at: null, ...extra,
    });
    setup(
      [
        { data: [{ id: 'p1', name: 'Torre I', slug: 't', published: true }] },
        { data: Array.from({ length: 8 }, (_, i) => row(`n${i}`)) }, // sin responder, las más viejas
        { data: [row('vencida', { status: 'contactado', created_at: '2026-12-01T10:00:00Z', next_step: 'Mandar planos', next_step_at: '2026-12-02' })] },
        { count: 23 }, { count: 0 }, // vencidos y para hoy
        { data: [] }, { data: [] }, { count: 0 }, // más adelante, semana, realizadas
        { data: [] }, { count: 0 }, // visitas por cerrar
        { count: 0 }, { count: 0 }, // período anterior: consultas y ventas cerradas
        { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, // conteos con las filas
      ],
      [{ data: { visitors: 0 } }],
    );
    const body = await (await get()).json();
    expect(body.attention).toHaveLength(8);
    expect(body.attention.map((l: { id: string }) => l.id)).toContain('vencida');
    expect(body.attention[0].id).toBe('vencida');
    expect(body.pasos.vencidos).toBe(23);
  });

  it('empresa sin proyectos: pasos en 0', async () => {
    setup([{ data: [] }]);
    expect((await (await get()).json()).pasos).toEqual({ vencidos: 0, paraHoy: 0 });
  });

  it('&parte=periodo: solo lo que depende del período', async () => {
    const { admin } = setup(
      [
        { data: [{ id: 'p1', name: 'Torre I', slug: 't', published: true }] },
        { data: [] }, { data: [] }, { data: [] }, { count: 0 }, { data: [] }, { data: [] }, { count: 0 }, { count: 0 },
      ],
      [{ data: { visitors: 3 } }],
    );
    const body = await (await get('7', '&parte=periodo')).json();
    expect(body.range).toBe('7');
    expect(body.totals.visitors).toBe(3);
    expect(body.attention).toBeUndefined();
    expect(body.weekVisits).toBeUndefined();
    expect(admin.from).toHaveBeenCalledTimes(9);
  });

  it('?project= ya no filtra nada: se ignora', async () => {
    setup([{ data: [] }]);
    expect((await get('30', '&project=ajeno')).status).toBe(200);
  });

  it('error de la base: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: null, error: { message: 'boom' } }]);
    expect((await get()).status).toBe(500);
    spy.mockRestore();
  });
});

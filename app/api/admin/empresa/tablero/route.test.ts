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

function setup(results: MockResult[], rpc: MockResult[] = []) {
  const admin = mockSupabase({ results });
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
        { data: [{ project_id: 'p1', status: 'nuevo' }, { project_id: 'p1', status: 'cerrado' }] }, // leads del período
        { data: [{ project_id: 'p1' }] }, // sin contactar
        { data: [{ id: 'l1', project_id: 'p1', name: 'Juan', unit_name: '3B', source: 'sitio', phone: '+54 9 11 5555-1234', email: 'j@x.com', created_at: '2026-12-09T10:00:00Z', assigned_to: 'user-9', next_step: 'Llamar', next_step_at: '2026-12-09' }] }, // sin responder, las más viejas
        { data: [{ id: 'l1', project_id: 'p1', name: 'Juan', unit_name: '3B', source: 'sitio', phone: '+54 9 11 5555-1234', email: 'j@x.com', created_at: '2026-12-09T10:00:00Z', assigned_to: 'user-9', next_step: 'Llamar', next_step_at: '2026-12-09' }] }, // próximo paso vencido
        { count: 1 }, // total de "para hacer"
        { data: [{ project_id: 'p1' }] }, // visitas próximas
        { data: [{ id: 'v1', project_id: 'p1', nombre: 'Ana', inicio: '2026-12-10T14:00:00Z', estado: 'confirmada' }] }, // lista
        { data: [{ id: 'v2', project_id: 'p1', nombre: 'Beto', inicio: '2026-12-11T14:00:00Z', estado: 'agendada' }] }, // de la semana
        { count: 2 }, // realizadas
        { data: [{ floors: { buildings: { project_id: 'p1' } }, status: 'sold', price: 100, currency: 'USD' }, { floors: { buildings: { project_id: 'p1' } }, status: 'available', price: 90, currency: 'USD' }] }, // units (join interno)
        { data: [] }, // cambios de etapa (tiempo de respuesta)
      ],
      [{ data: { visitors: 40 } }],
    );
    vi.mocked(requireSalesCompany).mockResolvedValue(company('gestor') as never);

    const res = await get('7');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.range).toBe('7');
    expect(body.totals).toMatchObject({ leads: 2, uncontacted: 1, upcomingVisits: 1, visitsDone: 2, visitors: 40, units: { total: 2, sold: 1, available: 1, reserved: 0 } });
    expect(body.totals.soldValue).toEqual([{ currency: 'USD', amount: 100 }]);
    expect(body.funnel.map((f: { key: string; count: number; pct: number }) => [f.key, f.count, f.pct])).toEqual([
      ['visitors', 40, 100], ['leads', 2, 5], ['contacted', 1, 3], ['negotiation', 1, 3], ['closed', 1, 3],
    ]);
    expect(body.attention).toEqual([
      expect.objectContaining({ id: 'l1', projectId: 'p1', projectName: 'Torre I', name: 'Juan', unitName: '3B', source: 'sitio', phone: '+54 9 11 5555-1234', email: 'j@x.com', createdAt: '2026-12-09T10:00:00Z', ageDays: expect.any(Number), assignedTo: 'user-9', nextStep: 'Llamar', nextStepAt: '2026-12-09' }),
    ]);
    expect(body.weekVisits).toEqual([{ id: 'v2', projectId: 'p1', projectName: 'Torre I', name: 'Beto', start: '2026-12-11T14:00:00Z', status: 'agendada' }]);
    expect(body.week.days).toHaveLength(7);
    expect(body.inventory).toMatchObject({ total: 2, sold: 1, available: 1 });
    expect(body.upcoming).toEqual([{ id: 'v1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', start: '2026-12-10T14:00:00Z', status: 'confirmada' }]);
    expect(body.projects[0]).toMatchObject({ id: 'p1', visitors: 40, leads: 2, uncontacted: 1, upcomingVisits: 1, unitsSold: 1, unitsTotal: 2 });

    // Proyectos acotados a la empresa de quien pide; visitantes con la sesión.
    expect(admin.from.mock.results[0].value.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(admin.from.mock.results[1].value.in).toHaveBeenCalledWith('project_id', ['p1']);
    // Las descartadas no cuentan: ni en el período, ni sin contactar, ni para hacer.
    for (const i of [1, 2, 3, 4, 5]) expect(admin.from.mock.results[i].value.is).toHaveBeenCalledWith('discarded_at', null);
    // Para hacer: las más viejas sin responder…
    const oldest = admin.from.mock.results[3].value;
    expect(oldest.eq).toHaveBeenCalledWith('status', 'nuevo');
    expect(oldest.order).toHaveBeenCalledWith('created_at', { ascending: true });
    expect(oldest.limit).toHaveBeenCalledWith(8);
    // …y las del próximo paso para hoy (hora Argentina) o antes, la más vencida primero.
    const overdue = admin.from.mock.results[4].value;
    expect(overdue.lte).toHaveBeenCalledWith('next_step_at', body.week.today);
    expect(overdue.order).toHaveBeenCalledWith('next_step_at', { ascending: true });
    expect(overdue.limit).toHaveBeenCalledWith(8);
    // El total: un head count de las dos condiciones juntas.
    const total = admin.from.mock.results[5].value;
    expect(total.select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
    expect(total.or).toHaveBeenCalledWith(`status.eq.nuevo,next_step_at.lte.${body.week.today}`);
    // La misma consulta en las dos listas aparece una vez.
    expect(body.attentionTotal).toBe(1);
    expect(session.rpc).toHaveBeenCalledWith('site_metrics_summary', expect.objectContaining({ p_project_id: 'p1' }));
  });

  it('para hacer: con 8 sin responder más viejas, la del próximo paso vencido igual aparece; el total es el real', async () => {
    const row = (id: string, extra: Record<string, unknown> = {}) => ({
      id, project_id: 'p1', name: id, unit_name: null, source: 'sitio', phone: null, email: null, created_at: '2026-11-01T10:00:00Z',
      assigned_to: null, next_step: null, next_step_at: null, ...extra,
    });
    setup(
      [
        { data: [{ id: 'p1', name: 'Torre I', slug: 't', published: true }] },
        { data: [] }, { data: [] },
        { data: Array.from({ length: 8 }, (_, i) => row(`n${i}`)) }, // sin responder, las más viejas
        { data: [row('vencida', { status: 'contactado', created_at: '2026-12-01T10:00:00Z', next_step: 'Mandar planos', next_step_at: '2026-12-02' })] },
        { count: 23 }, // total
        { data: [] }, { data: [] }, { data: [] }, { count: 0 }, { data: [] },
        { data: [] }, // cambios de etapa (tiempo de respuesta)
      ],
      [{ data: { visitors: 0 } }],
    );
    const body = await (await get()).json();
    expect(body.attention).toHaveLength(8);
    expect(body.attention.map((l: { id: string }) => l.id)).toContain('vencida');
    expect(body.attention[0].id).toBe('vencida');
    expect(body.attentionTotal).toBe(23);
  });

  it('empresa sin proyectos: attentionTotal en 0', async () => {
    setup([{ data: [] }]);
    expect((await (await get()).json()).attentionTotal).toBe(0);
  });

  it('?project= de otra empresa: 404 sin consultar nada más', async () => {
    const { admin } = setup([{ data: [{ id: 'p1', name: 'Torre I', slug: 't', published: true }] }]);
    const res = await get('30', '&project=ajeno');
    expect(res.status).toBe(404);
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('?project= vacío devuelve todos los proyectos', async () => {
    setup([{ data: [] }]);
    expect((await get('30', '&project=')).status).toBe(200);
  });

  it('?project= propio filtra el inventario y deja la tabla de proyectos completa', async () => {
    setup(
      [
        { data: [{ id: 'p1', name: 'A', slug: 'a', published: true }, { id: 'p2', name: 'B', slug: 'b', published: true }] },
        { data: [] }, { data: [] }, { data: [] }, { data: [] }, { count: 0 }, { data: [] }, { data: [] }, { data: [] }, { count: 0 },
        { data: [{ floors: { buildings: { project_id: 'p1' } }, status: 'sold', price: 10, currency: 'USD' }, { floors: { buildings: { project_id: 'p2' } }, status: 'available', price: 5, currency: 'USD' }, { floors: { buildings: { project_id: 'p2' } }, status: 'available', price: 5, currency: 'USD' }] }, // units
        { data: [] }, // cambios de etapa (tiempo de respuesta)
      ],
      [{ data: { visitors: 1 } }, { data: { visitors: 1 } }],
    );
    const body = await (await get('30', '&project=p2')).json();
    expect(body.inventory).toMatchObject({ total: 2, sold: 0, available: 2 });
    expect(body.totals.units.total).toBe(3);
    expect(body.projects).toHaveLength(2);
  });

  it('error de la base: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: null, error: { message: 'boom' } }]);
    expect((await get()).status).toBe(500);
    spy.mockRestore();
  });
});

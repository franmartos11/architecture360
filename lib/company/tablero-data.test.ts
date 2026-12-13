import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ companyProjects: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/company/equipo-data', () => ({ loadEquipo: vi.fn() }));

import { companyProjects, type MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { loadTablero } from './tablero-data';
import { loadEquipo } from '@/lib/company/equipo-data';

const company = { id: 'c1', name: 'Acme', status: 'approved', maxProjects: 8, role: 'administrador' } as MyCompany;
const P1 = { id: 'p1', name: 'Torre I', slug: 'torre-i', published: true };
const unit = (project: string, status: string) => ({ floors: { buildings: { project_id: project } }, status });

// leads período, sin contactar, más viejas, pasos (lista, vencidos, para hoy), visitas próximas, más adelante, semana,
// realizadas, unidades, cambios de etapa, visitas por cerrar (lista y total), período anterior (consultas y ventas
// cerradas; no con range 'all')
const queue = (units: MockResult, etapas: MockResult = { data: [] }, extra: MockResult[] = [{ data: [] }, { count: 0 }, { count: 0 }, { count: 0 }]): MockResult[] => [
  { data: [{ id: 'l1', project_id: 'p1', status: 'nuevo', created_at: '2026-12-10T10:00:00Z' }] }, { data: [{ project_id: 'p1', assigned_to: null }] }, { data: [] }, { data: [] }, { count: 0 }, { count: 0 },
  { data: [] }, { data: [] }, { data: [] }, { count: 0 }, units, etapas, ...extra,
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
    vi.mocked(loadEquipo).mockReset().mockResolvedValue({ members: [{ userId: 'u1', name: 'Agustín', role: 'gestor' }] });
  });

  it('devuelve la forma del tablero con los números de la empresa', async () => {
    const { session } = setup(queue({ data: [unit('p1', 'sold'), unit('p1', 'available')] }));
    const data = await loadTablero(company, { range: '7' });
    expect(data).toMatchObject({
      range: '7',
      company: { name: 'Acme', maxProjects: 8, projectCount: 1 },
      attention: [], pasos: { vencidos: 0, paraHoy: 0 }, later: [], weekVisits: [],
      origenes: [{ label: 'Sin origen', count: 1 }],
    });
    expect(data.totals).toEqual({ leads: 1, uncontacted: 1, upcomingVisits: 0, visitsDone: 0, visitors: 10, fromSite: 0 });
    expect(data.projects[0]).toMatchObject({ unitsTotal: 2, unitsSold: 1 });
    expect(data.week.days).toHaveLength(7);
    expect(session.rpc).toHaveBeenCalledWith('site_metrics_summary', expect.objectContaining({ p_project_id: 'p1' }));
  });

  it('las unidades salen en una sola consulta con join interno, sin pasar antes por floors ni buildings', async () => {
    const { admin } = setup(queue({ data: [unit('p1', 'sold')] }));
    await loadTablero(company, { range: '30' });
    const tables = admin.from.mock.calls.map((c) => c[0]);
    expect(tables).not.toContain('floors');
    expect(tables).not.toContain('buildings');
    expect(tables.filter((t) => t === 'units')).toHaveLength(1);
    const q = admin.from.mock.results[tables.indexOf('units')].value;
    // Solo el estado: el precio y la moneda no se usan.
    expect(q.select).toHaveBeenCalledWith('status, floors!inner(buildings!inner(project_id))');
    expect(q.in).toHaveBeenCalledWith('floors.buildings.project_id', ['p1']);
  });

  it('acepta floors y buildings como arreglos (forma alternativa de PostgREST)', async () => {
    const arr = (project: string, status: string) => ({ floors: [{ buildings: [{ project_id: project }] }], status });
    setup(queue({ data: [arr('p1', 'sold'), arr('p1', 'available')] }));
    const data = await loadTablero(company, { range: '30' });
    expect(data.projects[0]).toMatchObject({ unitsTotal: 2, unitsSold: 1 });
  });

  it('tiempo de respuesta: el primer cambio de etapa de cada consulta del período, con el nombre de quien lo hizo', async () => {
    const leads = { data: [
      { id: 'l1', project_id: 'p1', status: 'contactado', created_at: '2026-12-10T10:00:00Z' },
      { id: 'l2', project_id: 'p1', status: 'nuevo', created_at: '2026-12-10T12:00:00Z' },
    ] };
    const etapas = { data: [
      { lead_id: 'l1', user_id: 'u1', created_at: '2026-12-10T12:00:00Z' },
      { lead_id: 'viejo', user_id: 'u9', created_at: '2026-12-10T12:00:00Z' },
    ] };
    const q = queue({ data: [] }, etapas);
    q[0] = leads;
    q[1] = { data: [{ project_id: 'p1', assigned_to: 'u9' }] };
    const { admin } = setup(q);
    const data = await loadTablero(company, { range: '30' });
    expect(data.respuesta).toEqual({
      respondidas: 1,
      medianaMs: 2 * 3_600_000,
      filas: [
        { userId: 'u1', name: 'Agustín', respondidas: 1, medianaMs: 2 * 3_600_000, enElDia: 1, sinResponder: 0 },
        { userId: 'u9', name: 'Alguien que ya no está', respondidas: 0, medianaMs: null, enElDia: 0, sinResponder: 1 },
      ],
    });
    const ev = admin.from.mock.results[admin.from.mock.calls.findIndex((c) => c[0] === 'lead_events')].value;
    expect(ev.eq).toHaveBeenCalledWith('kind', 'etapa');
    expect(ev.in).toHaveBeenCalledWith('project_id', ['p1']);
  });

  it('origenes: las consultas del período por origen, de más a menos', async () => {
    const q = queue({ data: [] });
    q[0] = { data: [
      { id: 'l1', project_id: 'p1', status: 'nuevo', source: 'whatsapp_bot', created_at: '2026-12-10T10:00:00Z' },
      { id: 'l2', project_id: 'p1', status: 'nuevo', source: 'sitio', created_at: '2026-12-10T10:00:00Z' },
      { id: 'l3', project_id: 'p1', status: 'nuevo', source: 'web', created_at: '2026-12-10T10:00:00Z' },
      { id: 'l4', project_id: 'p1', status: 'nuevo', source: null, created_at: '2026-12-10T10:00:00Z' },
    ] };
    const { admin } = setup(q);
    const data = await loadTablero(company, { range: '30' });
    expect(data.origenes).toEqual([{ label: 'Sitio', count: 2 }, { label: 'WhatsApp', count: 1 }, { label: 'Sin origen', count: 1 }]);
    expect(admin.from.mock.results[0].value.select).toHaveBeenCalledWith(expect.stringContaining('source'));
  });

  it('si fallan los visitantes de un proyecto, el tablero carga igual y lo marca', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(companyProjects).mockResolvedValue([P1, { ...P1, id: 'p2', name: 'B' }]);
    setup(queue({ data: [] }), [{ data: { visitors: 7 } }, { data: null, error: { message: 'timeout' } }]);
    const data = await loadTablero(company, { range: '30' });
    expect(data.visitorsFailed).toEqual(['p2']);
    expect(data.totals.visitors).toBe(7);
    expect(data.projects.find((p) => p.id === 'p2')!.visitors).toBe(0);
    spy.mockRestore();
  });

  it('para hacer: cada consulta con el nombre de su responsable', async () => {
    const row = (id: string, assigned: string | null) => ({ id, project_id: 'p1', name: id, status: 'nuevo', unit_name: null, source: null, phone: null, email: null, created_at: '2026-12-10T10:00:00Z', assigned_to: assigned, next_step: null, next_step_at: null });
    const q = queue({ data: [] });
    q[2] = { data: [row('l1', 'u1'), row('l2', null), row('l3', 'u-viejo')] };
    setup(q);
    const data = await loadTablero(company, { range: '30' });
    expect(data.attention.map((a) => [a.id, a.assignedName, a.status])).toEqual([['l1', 'Agustín', 'nuevo'], ['l2', null, 'nuevo'], ['l3', 'Alguien que ya no está', 'nuevo']]);
  });

  it('pasos: cuántas tienen el próximo paso vencido y cuántas para hoy, con los filtros de Consultas', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    const q = queue({ data: [] });
    q[4] = { count: 3 };
    q[5] = { count: 2 };
    const { admin } = setup(q);
    const data = await loadTablero(company, { range: '30', now });
    expect(data.pasos).toEqual({ vencidos: 3, paraHoy: 2 });
    const [venc, hoy] = [admin.from.mock.results[4].value, admin.from.mock.results[5].value];
    expect(venc.lt).toHaveBeenCalledWith('next_step_at', '2026-12-10');
    expect(venc.is).toHaveBeenCalledWith('discarded_at', null);
    expect(hoy.eq).toHaveBeenCalledWith('next_step_at', '2026-12-10');
  });

  it('semana con las realizadas (la grilla no las pierde) y "más adelante" después de la semana, hasta 3', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    const q = queue({ data: [] });
    q[7] = { data: [{ id: 'v9', project_id: 'p1', nombre: 'Lu', inicio: '2026-12-18T19:00:00Z', fin: '2026-12-18T20:00:00Z', estado: 'agendada' }] };
    q[8] = { data: [{ id: 'v1', project_id: 'p1', nombre: 'Ana', inicio: '2026-12-08T13:00:00Z', fin: '2026-12-08T14:00:00Z', estado: 'realizada' }] };
    const { admin } = setup(q);
    const data = await loadTablero(company, { range: '30', now });
    expect(data.weekVisits.map((v) => [v.id, v.status, v.end])).toEqual([['v1', 'realizada', '2026-12-08T14:00:00Z']]);
    expect(data.later.map((v) => v.id)).toEqual(['v9']);
    expect(data.now).toBe(now.toISOString());
    const [later, week] = [admin.from.mock.results[7].value, admin.from.mock.results[8].value];
    expect(later.gt).toHaveBeenCalledWith('inicio', '2026-12-14T02:59:59.999Z');
    expect(later.limit).toHaveBeenCalledWith(3);
    expect(week.in).toHaveBeenCalledWith('estado', ['agendada', 'confirmada', 'realizada']);
  });

  it('solo el período: no lee lo de hoy (para hacer, semana, por cerrar) ni la tarjeta de primeros pasos', async () => {
    const { admin } = setup([
      { data: [{ id: 'l1', project_id: 'p1', status: 'nuevo', created_at: '2026-12-10T10:00:00Z' }] }, { data: [] }, { data: [] }, { count: 2 },
      { data: [] }, { data: [] }, { count: 0 }, { count: 0 },
    ]);
    const data = await loadTablero(company, { range: '7', soloPeriodo: true });
    expect(admin.from.mock.calls.map((c) => c[0])).toEqual(['leads', 'leads', 'wa_visitas', 'wa_visitas', 'units', 'lead_events', 'leads', 'lead_events']);
    expect(Object.keys(data).sort()).toEqual(['cerradas', 'funnel', 'origenes', 'previo', 'projects', 'range', 'respuesta', 'totals', 'visitorsFailed']);
    expect(data.totals).toMatchObject({ leads: 1, visitsDone: 2 });
  });

  it('visitas por cerrar: las del último mes que terminaron y siguen agendadas o confirmadas, la más reciente primero', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    const { admin } = setup(queue({ data: [] }, { data: [], }, [
      { data: [{ id: 'v1', project_id: 'p1', nombre: 'Ana', inicio: '2026-12-09T13:00:00Z', fin: '2026-12-09T14:00:00Z', estado: 'confirmada' }] },
      { count: 7 }, { count: 0 }, { count: 0 },
    ]));
    const data = await loadTablero(company, { range: '30', now });
    expect(data.porCerrar).toEqual([{ id: 'v1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', start: '2026-12-09T13:00:00Z', end: '2026-12-09T14:00:00Z', status: 'confirmada' }]);
    expect(data.porCerrarTotal).toBe(7);
    const list = admin.from.mock.results[12].value;
    expect(admin.from.mock.calls[12][0]).toBe('wa_visitas');
    expect(list.in).toHaveBeenCalledWith('estado', ['agendada', 'confirmada']);
    expect(list.lt).toHaveBeenCalledWith('fin', now.toISOString());
    expect(list.gte).toHaveBeenCalledWith('inicio', '2026-11-10T15:00:00.000Z');
    expect(list.order).toHaveBeenCalledWith('inicio', { ascending: false });
    expect(list.limit).toHaveBeenCalledWith(5);
  });

  it('período anterior: mismo largo justo antes; ventas cerradas = las que pasaron a Cerrado dentro de cada período', async () => {
    const now = new Date('2026-12-10T00:00:00Z');
    const etapas = { data: [
      { lead_id: 'l1', user_id: 'u1', created_at: '2026-12-05T10:00:00Z', body: 'Etapa: Negociación → Cerrado' },
      { lead_id: 'l2', user_id: 'u1', created_at: '2026-12-06T10:00:00Z', body: 'Etapa: Nuevo → Contactado' },
      { lead_id: 'l3', user_id: 'u1', created_at: '2026-12-07T10:00:00Z', body: 'Etapa: Contactado → Cerrado' },
    ] };
    const { admin } = setup(queue({ data: [] }, etapas, [{ data: [] }, { count: 0 }, { count: 40 }, { count: 3 }]));
    const data = await loadTablero(company, { range: '7', now });
    expect(data.previo).toEqual({ leads: 40, closed: 3 });
    expect(data.cerradas).toBe(2);
    const prev = admin.from.mock.results[14].value;
    const prevClosed = admin.from.mock.results[15].value;
    expect(prev.gte).toHaveBeenCalledWith('created_at', '2026-11-26T00:00:00.000Z');
    expect(prev.lt).toHaveBeenCalledWith('created_at', '2026-12-03T00:00:00.000Z');
    expect(prev.is).toHaveBeenCalledWith('discarded_at', null);
    expect(prev.eq).not.toHaveBeenCalled();
    expect(admin.from.mock.calls[15][0]).toBe('lead_events');
    expect(prevClosed.eq).toHaveBeenCalledWith('kind', 'etapa');
    expect(prevClosed.like).toHaveBeenCalledWith('body', '%→ Cerrado');
    expect(prevClosed.gte).toHaveBeenCalledWith('created_at', '2026-11-26T00:00:00.000Z');
    expect(prevClosed.lt).toHaveBeenCalledWith('created_at', '2026-12-03T00:00:00.000Z');
  });

  it('con "Todo" no hay período anterior y no se pide', async () => {
    const { admin } = setup(queue({ data: [] }, { data: [] }, [{ data: [] }, { count: 0 }]));
    const data = await loadTablero(company, { range: 'all' });
    expect(data.previo).toBeNull();
    expect(admin.from).toHaveBeenCalledTimes(14);
  });

  it('empresa sin proyectos: todo en cero', async () => {
    vi.mocked(companyProjects).mockResolvedValue([]);
    setup([]);
    const data = await loadTablero(company, { range: '30' });
    expect(data.projects).toEqual([]);
    expect(data.pasos).toEqual({ vencidos: 0, paraHoy: 0 });
    expect(data.later).toEqual([]);
  });

  it('error de la base: lo tira', async () => {
    setup([{ data: null, error: { message: 'boom' } }, ...queue({ data: [] }).slice(1)]);
    await expect(loadTablero(company, { range: '30' })).rejects.toBeTruthy();
  });
});

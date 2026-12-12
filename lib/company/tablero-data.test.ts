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
const unit = (project: string, status: string, price: number) => ({ floors: { buildings: { project_id: project } }, status, price, currency: 'USD' });

// leads período, sin contactar, más viejas, vencidas, total, visitas próximas, lista, semana, realizadas, unidades, cambios de etapa,
// visitas por cerrar (lista y total), período anterior (consultas y ventas cerradas; no con range 'all')
const queue = (units: MockResult, etapas: MockResult = { data: [] }, extra: MockResult[] = [{ data: [] }, { count: 0 }, { count: 0 }, { count: 0 }]): MockResult[] => [
  { data: [{ id: 'l1', project_id: 'p1', status: 'nuevo', created_at: '2026-12-10T10:00:00Z' }] }, { data: [{ project_id: 'p1', assigned_to: null }] }, { data: [] }, { data: [] }, { count: 0 },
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
    const { session } = setup(queue({ data: [unit('p1', 'sold', 100), unit('p1', 'available', 90)] }));
    const data = await loadTablero(company, { range: '7' });
    expect(data).toMatchObject({
      range: '7',
      company: { name: 'Acme', maxProjects: 8, projectCount: 1 },
      attention: [], attentionTotal: 0, upcoming: [], weekVisits: [],
      origenes: [{ label: 'Sin origen', count: 1 }],
    });
    expect(data.totals).toMatchObject({ leads: 1, uncontacted: 1, visitors: 10, units: { total: 2, sold: 1 } });
    expect(data.week.days).toHaveLength(7);
    expect(session.rpc).toHaveBeenCalledWith('site_metrics_summary', expect.objectContaining({ p_project_id: 'p1' }));
  });

  it('las unidades salen en una sola consulta con join interno, sin pasar antes por floors ni buildings', async () => {
    const { admin } = setup(queue({ data: [unit('p1', 'sold', 1)] }));
    await loadTablero(company, { range: '30' });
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
    const data = await loadTablero(company, { range: '30' });
    expect(data.totals.units).toMatchObject({ total: 2, sold: 1, available: 1 });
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
    const row = (id: string, assigned: string | null) => ({ id, project_id: 'p1', name: id, unit_name: null, source: null, phone: null, email: null, created_at: '2026-12-10T10:00:00Z', assigned_to: assigned, next_step: null, next_step_at: null });
    const q = queue({ data: [] });
    q[2] = { data: [row('l1', 'u1'), row('l2', null), row('l3', 'u-viejo')] };
    setup(q);
    const data = await loadTablero(company, { range: '30' });
    expect(data.attention.map((a) => [a.id, a.assignedName])).toEqual([['l1', 'Agustín'], ['l2', null], ['l3', 'Alguien que ya no está']]);
  });

  it('visitas por cerrar: las del último mes que terminaron y siguen agendadas o confirmadas, la más reciente primero', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    const { admin } = setup(queue({ data: [] }, { data: [], }, [
      { data: [{ id: 'v1', project_id: 'p1', nombre: 'Ana', inicio: '2026-12-09T13:00:00Z', estado: 'confirmada' }] },
      { count: 7 }, { count: 0 }, { count: 0 },
    ]));
    const data = await loadTablero(company, { range: '30', now });
    expect(data.porCerrar).toEqual([{ id: 'v1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', start: '2026-12-09T13:00:00Z', status: 'confirmada' }]);
    expect(data.porCerrarTotal).toBe(7);
    const list = admin.from.mock.results[11].value;
    expect(admin.from.mock.calls[11][0]).toBe('wa_visitas');
    expect(list.in).toHaveBeenCalledWith('estado', ['agendada', 'confirmada']);
    expect(list.lt).toHaveBeenCalledWith('fin', now.toISOString());
    expect(list.gte).toHaveBeenCalledWith('inicio', '2026-11-10T15:00:00.000Z');
    expect(list.order).toHaveBeenCalledWith('inicio', { ascending: false });
    expect(list.limit).toHaveBeenCalledWith(5);
  });

  it('período anterior: mismo largo justo antes, consultas y ventas cerradas', async () => {
    const now = new Date('2026-12-10T00:00:00Z');
    const { admin } = setup(queue({ data: [] }, { data: [] }, [{ data: [] }, { count: 0 }, { count: 40 }, { count: 3 }]));
    const data = await loadTablero(company, { range: '7', now });
    expect(data.previo).toEqual({ leads: 40, closed: 3 });
    const prev = admin.from.mock.results[13].value;
    const prevClosed = admin.from.mock.results[14].value;
    expect(prev.gte).toHaveBeenCalledWith('created_at', '2026-11-26T00:00:00.000Z');
    expect(prev.lt).toHaveBeenCalledWith('created_at', '2026-12-03T00:00:00.000Z');
    expect(prev.is).toHaveBeenCalledWith('discarded_at', null);
    expect(prev.eq).not.toHaveBeenCalled();
    expect(prevClosed.eq).toHaveBeenCalledWith('status', 'cerrado');
  });

  it('con "Todo" no hay período anterior y no se pide', async () => {
    const { admin } = setup(queue({ data: [] }, { data: [] }, [{ data: [] }, { count: 0 }]));
    const data = await loadTablero(company, { range: 'all' });
    expect(data.previo).toBeNull();
    expect(admin.from).toHaveBeenCalledTimes(13);
  });

  it('empresa sin proyectos: todo en cero', async () => {
    vi.mocked(companyProjects).mockResolvedValue([]);
    setup([]);
    const data = await loadTablero(company, { range: '30' });
    expect(data.projects).toEqual([]);
    expect(data.attentionTotal).toBe(0);
  });

  it('error de la base: lo tira', async () => {
    setup([{ data: null, error: { message: 'boom' } }, ...queue({ data: [] }).slice(1)]);
    await expect(loadTablero(company, { range: '30' })).rejects.toBeTruthy();
  });
});

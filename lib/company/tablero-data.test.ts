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

// Lo que lee el tablero con .from(), por nombre. Primero lo de hoy y el período anterior
// (en ese orden); los conteos bajando filas van al final: solo sin las funciones de la base.
type Nombre =
  | 'oldest' | 'overdue' | 'vencidos' | 'paraHoy' | 'later' | 'week' | 'done' | 'porCerrar' | 'porCerrarCount'
  | 'prevLeads' | 'prevClosed' | 'leads' | 'uncontacted' | 'upcoming' | 'units' | 'etapas';
const DEF: Record<Nombre, MockResult> = {
  oldest: { data: [] }, overdue: { data: [] }, vencidos: { count: 0 }, paraHoy: { count: 0 }, later: { data: [] }, week: { data: [] },
  done: { count: 0 }, porCerrar: { data: [] }, porCerrarCount: { count: 0 }, prevLeads: { count: 0 }, prevClosed: { count: 0 },
  leads: { data: [{ id: 'l1', project_id: 'p1', status: 'nuevo', created_at: '2026-12-10T10:00:00Z' }] },
  uncontacted: { data: [{ project_id: 'p1', assigned_to: null }] }, upcoming: { data: [] }, units: { data: [] }, etapas: { data: [] },
};
function cola(o: Partial<Record<Nombre, MockResult>> = {}, opts: { range?: string; solo?: boolean; base?: boolean } = {}) {
  const d = { ...DEF, ...o };
  const orden: Nombre[] = [
    ...(opts.solo ? [] : (['oldest', 'overdue', 'vencidos', 'paraHoy', 'later', 'week'] as Nombre[])),
    'done',
    ...(opts.solo ? [] : (['porCerrar', 'porCerrarCount'] as Nombre[])),
    ...(opts.range === 'all' ? [] : (['prevLeads', 'prevClosed'] as Nombre[])),
    ...(opts.base ? [] : (['leads', 'uncontacted', 'upcoming', 'units', 'etapas'] as Nombre[])),
  ];
  return { results: orden.map((n) => d[n]), at: (n: Nombre) => orden.indexOf(n) };
}

// Sin las funciones nuevas (falta correr el SQL): visitantes, conteos y tiempos de respuesta.
const sin = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
const SIN_FUNCIONES: MockResult[] = [sin, sin, sin];

function setup(results: MockResult[], { adminRpc = SIN_FUNCIONES, sessionRpc = [{ data: { visitors: 10 } }] }: { adminRpc?: MockResult[]; sessionRpc?: MockResult[] } = {}) {
  const admin = mockSupabase({ results, rpc: adminRpc });
  const session = mockSupabase({ rpc: sessionRpc });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  vi.mocked(createClient).mockResolvedValue(session as never);
  return { admin, session };
}

describe('loadTablero', () => {
  beforeEach(() => {
    vi.mocked(companyProjects).mockReset().mockResolvedValue([P1]);
    vi.mocked(loadEquipo).mockReset().mockResolvedValue({ members: [{ userId: 'u1', name: 'Agustín', role: 'gestor' }] });
  });

  describe('con las funciones de la base', () => {
    const conteo = (kind: string, k1: string | null, k2: string | null, n: number, project_id = 'p1') => ({ kind, project_id, k1, k2, n });

    it('una llamada cuenta consultas, sin responder, visitas, unidades y cierres; otra el tiempo de respuesta; otra los visitantes', async () => {
      const now = new Date('2026-12-10T15:00:00Z');
      const { admin, session } = setup(cola({}, { base: true }).results, {
        adminRpc: [
          { data: [{ project_id: 'p1', visitors: '120' }] },
          { data: [
            conteo('consulta', 'nuevo', 'whatsapp_bot', 3), conteo('consulta', 'cerrado', 'sitio', 2), conteo('consulta', 'contactado', null, '1' as unknown as number),
            conteo('sin_responder', 'u1', null, 2), conteo('sin_responder', null, null, 1),
            conteo('visita', null, null, 4),
            conteo('unidad', 'sold', null, 5), conteo('unidad', 'available', null, 15),
            conteo('cierre', null, null, 2),
          ] },
          { data: [
            { user_id: 'u1', total: false, respondidas: 4, mediana_ms: 7_200_000, en_el_dia: 3 },
            { user_id: null, total: false, respondidas: 1, mediana_ms: 60_000, en_el_dia: 1 },
            { user_id: null, total: true, respondidas: '5', mediana_ms: '3600000', en_el_dia: 4 },
          ] },
        ],
      });
      const data = await loadTablero(company, { range: '30', now });

      expect(data.totals).toEqual({ leads: 6, uncontacted: 3, upcomingVisits: 4, visitsDone: 0, visitors: 120, fromSite: 2 });
      expect(data.funnel.map((f) => [f.key, f.count])).toEqual([['leads', 6], ['contacted', 3], ['negotiation', 2], ['closed', 2]]);
      expect(data.origenes).toEqual([{ label: 'WhatsApp', count: 3 }, { label: 'Sitio', count: 2 }, { label: 'Sin origen', count: 1 }]);
      expect(data.projects[0]).toMatchObject({ leads: 6, uncontacted: 3, upcomingVisits: 4, unitsSold: 5, unitsTotal: 20, visitors: 120 });
      expect(data.cerradas).toBe(2);
      // La fila del bot (sin user_id) no es de nadie; el total de la empresa sí la cuenta.
      expect(data.respuesta).toEqual({
        respondidas: 5, medianaMs: 3_600_000,
        filas: [
          { userId: 'u1', name: 'Agustín', respondidas: 4, medianaMs: 7_200_000, enElDia: 3, sinResponder: 2 },
          { userId: null, name: 'Sin asignar', respondidas: 0, medianaMs: null, enElDia: 0, sinResponder: 1 },
        ],
      });

      // No baja filas para contar: ni consultas del período, ni unidades, ni cambios de etapa.
      const tables = admin.from.mock.calls.map((c) => c[0]);
      expect(tables).not.toContain('units');
      expect(tables.filter((t) => t === 'lead_events')).toHaveLength(1); // solo el head count del período anterior
      expect(session.rpc).not.toHaveBeenCalled();
      expect(admin.rpc).toHaveBeenCalledWith('company_site_visitors', { p_project_ids: ['p1'], p_since: '2026-11-10T15:00:00.000Z' });
      expect(admin.rpc).toHaveBeenCalledWith('company_tablero_counts', { p_project_ids: ['p1'], p_since: '2026-11-10T15:00:00.000Z', p_now: now.toISOString() });
      expect(admin.rpc).toHaveBeenCalledWith('company_response_times', { p_project_ids: ['p1'], p_since: '2026-11-10T15:00:00.000Z' });
    });

    it('un proyecto sin visitantes en el período queda en 0 (la función solo devuelve los que tienen)', async () => {
      vi.mocked(companyProjects).mockResolvedValue([P1, { ...P1, id: 'p2', name: 'B' }]);
      setup(cola({}, { base: true }).results, { adminRpc: [{ data: [{ project_id: 'p1', visitors: 7 }] }, { data: [] }, { data: [] }] });
      const data = await loadTablero(company, { range: '30' });
      expect(data.projects.map((p) => [p.id, p.visitors])).toEqual([['p1', 7], ['p2', 0]]);
      expect(data.visitorsFailed).toEqual([]);
    });

    it('si los conteos fallan por otra cosa: lo registra y cuenta con las filas', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setup(cola().results, { adminRpc: [{ data: [] }, { data: null, error: { code: '57014', message: 'timeout' } }, { data: [] }] });
      const data = await loadTablero(company, { range: '30' });
      expect(data.totals.leads).toBe(1);
      expect(spy).toHaveBeenCalledWith('[tablero] conteos en la base', expect.objectContaining({ code: '57014' }));
      spy.mockRestore();
    });
  });

  describe('sin las funciones (la forma de antes: bajar las filas y contarlas)', () => {
    it('devuelve la forma del tablero con los números de la empresa', async () => {
      const { session } = setup(cola({ units: { data: [unit('p1', 'sold'), unit('p1', 'available')] } }).results);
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
      const { admin } = setup(cola({ units: { data: [unit('p1', 'sold')] } }).results);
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
      setup(cola({ units: { data: [arr('p1', 'sold'), arr('p1', 'available')] } }).results);
      const data = await loadTablero(company, { range: '30' });
      expect(data.projects[0]).toMatchObject({ unitsTotal: 2, unitsSold: 1 });
    });

    it('tiempo de respuesta: el primer cambio de etapa de cada consulta del período, con el nombre de quien lo hizo', async () => {
      const { admin } = setup(cola({
        leads: { data: [
          { id: 'l1', project_id: 'p1', status: 'contactado', created_at: '2026-12-10T10:00:00Z' },
          { id: 'l2', project_id: 'p1', status: 'nuevo', created_at: '2026-12-10T12:00:00Z' },
        ] },
        uncontacted: { data: [{ project_id: 'p1', assigned_to: 'u9' }] },
        etapas: { data: [
          { lead_id: 'l1', user_id: 'u1', created_at: '2026-12-10T12:00:00Z' },
          { lead_id: 'viejo', user_id: 'u9', created_at: '2026-12-10T12:00:00Z' },
        ] },
      }).results);
      const data = await loadTablero(company, { range: '30' });
      expect(data.respuesta).toEqual({
        respondidas: 1,
        medianaMs: 2 * 3_600_000,
        filas: [
          { userId: 'u1', name: 'Agustín', respondidas: 1, medianaMs: 2 * 3_600_000, enElDia: 1, sinResponder: 0 },
          { userId: 'u9', name: 'Alguien que ya no está', respondidas: 0, medianaMs: null, enElDia: 0, sinResponder: 1 },
        ],
      });
      const ev = admin.from.mock.results[admin.from.mock.calls.findLastIndex((c) => c[0] === 'lead_events')].value;
      expect(ev.eq).toHaveBeenCalledWith('kind', 'etapa');
      expect(ev.in).toHaveBeenCalledWith('project_id', ['p1']);
    });

    it('origenes: las consultas del período por origen, de más a menos', async () => {
      const c = cola({ leads: { data: [
        { id: 'l1', project_id: 'p1', status: 'nuevo', source: 'whatsapp_bot', created_at: '2026-12-10T10:00:00Z' },
        { id: 'l2', project_id: 'p1', status: 'nuevo', source: 'sitio', created_at: '2026-12-10T10:00:00Z' },
        { id: 'l3', project_id: 'p1', status: 'nuevo', source: 'web', created_at: '2026-12-10T10:00:00Z' },
        { id: 'l4', project_id: 'p1', status: 'nuevo', source: null, created_at: '2026-12-10T10:00:00Z' },
      ] } });
      const { admin } = setup(c.results);
      const data = await loadTablero(company, { range: '30' });
      expect(data.origenes).toEqual([{ label: 'Sitio', count: 2 }, { label: 'WhatsApp', count: 1 }, { label: 'Sin origen', count: 1 }]);
      expect(admin.from.mock.results[c.at('leads')].value.select).toHaveBeenCalledWith(expect.stringContaining('source'));
    });

    it('ventas cerradas en el período: los cambios de etapa a Cerrado', async () => {
      setup(cola({ etapas: { data: [
        { lead_id: 'l1', user_id: 'u1', created_at: '2026-12-05T10:00:00Z', body: 'Etapa: Negociación → Cerrado' },
        { lead_id: 'l2', user_id: 'u1', created_at: '2026-12-06T10:00:00Z', body: 'Etapa: Nuevo → Contactado' },
        { lead_id: 'l3', user_id: 'u1', created_at: '2026-12-07T10:00:00Z', body: 'Etapa: Contactado → Cerrado' },
      ] } }).results);
      const data = await loadTablero(company, { range: '30' });
      expect(data.cerradas).toBe(2);
    });

    it('si fallan los visitantes de un proyecto, el tablero carga igual y lo marca', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(companyProjects).mockResolvedValue([P1, { ...P1, id: 'p2', name: 'B' }]);
      setup(cola().results, { sessionRpc: [{ data: { visitors: 7 } }, { data: null, error: { message: 'timeout' } }] });
      const data = await loadTablero(company, { range: '30' });
      expect(data.visitorsFailed).toEqual(['p2']);
      expect(data.totals.visitors).toBe(7);
      expect(data.projects.find((p) => p.id === 'p2')!.visitors).toBe(0);
      spy.mockRestore();
    });
  });

  it('para hacer: cada consulta con el nombre de su responsable', async () => {
    const row = (id: string, assigned: string | null) => ({ id, project_id: 'p1', name: id, status: 'nuevo', unit_name: null, source: null, phone: null, email: null, created_at: '2026-12-10T10:00:00Z', assigned_to: assigned, next_step: null, next_step_at: null });
    setup(cola({ oldest: { data: [row('l1', 'u1'), row('l2', null), row('l3', 'u-viejo')] } }).results);
    const data = await loadTablero(company, { range: '30' });
    expect(data.attention.map((a) => [a.id, a.assignedName, a.status])).toEqual([['l1', 'Agustín', 'nuevo'], ['l2', null, 'nuevo'], ['l3', 'Alguien que ya no está', 'nuevo']]);
  });

  it('pasos: cuántas tienen el próximo paso vencido y cuántas para hoy, con los filtros de Consultas', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    const c = cola({ vencidos: { count: 3 }, paraHoy: { count: 2 } });
    const { admin } = setup(c.results);
    const data = await loadTablero(company, { range: '30', now });
    expect(data.pasos).toEqual({ vencidos: 3, paraHoy: 2 });
    const [venc, hoy] = [admin.from.mock.results[c.at('vencidos')].value, admin.from.mock.results[c.at('paraHoy')].value];
    expect(venc.lt).toHaveBeenCalledWith('next_step_at', '2026-12-10');
    expect(venc.is).toHaveBeenCalledWith('discarded_at', null);
    expect(hoy.eq).toHaveBeenCalledWith('next_step_at', '2026-12-10');
  });

  it('semana con las realizadas (la grilla no las pierde) y "más adelante" después de la semana, hasta 3', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    const c = cola({
      later: { data: [{ id: 'v9', project_id: 'p1', nombre: 'Lu', inicio: '2026-12-18T19:00:00Z', fin: '2026-12-18T20:00:00Z', estado: 'agendada' }] },
      week: { data: [{ id: 'v1', project_id: 'p1', nombre: 'Ana', inicio: '2026-12-08T13:00:00Z', fin: '2026-12-08T14:00:00Z', estado: 'realizada' }] },
    });
    const { admin } = setup(c.results);
    const data = await loadTablero(company, { range: '30', now });
    expect(data.weekVisits.map((v) => [v.id, v.status, v.end])).toEqual([['v1', 'realizada', '2026-12-08T14:00:00Z']]);
    expect(data.later.map((v) => v.id)).toEqual(['v9']);
    expect(data.now).toBe(now.toISOString());
    const [later, week] = [admin.from.mock.results[c.at('later')].value, admin.from.mock.results[c.at('week')].value];
    expect(later.gt).toHaveBeenCalledWith('inicio', '2026-12-14T02:59:59.999Z');
    expect(later.limit).toHaveBeenCalledWith(3);
    expect(week.in).toHaveBeenCalledWith('estado', ['agendada', 'confirmada', 'realizada']);
  });

  it('solo el período: no lee lo de hoy (para hacer, semana, por cerrar) ni la tarjeta de primeros pasos', async () => {
    const { admin } = setup(cola({ done: { count: 2 } }, { range: '7', solo: true }).results);
    const data = await loadTablero(company, { range: '7', soloPeriodo: true });
    expect(admin.from.mock.calls.map((c) => c[0])).toEqual(['wa_visitas', 'leads', 'lead_events', 'leads', 'leads', 'wa_visitas', 'units', 'lead_events']);
    expect(Object.keys(data).sort()).toEqual(['cerradas', 'funnel', 'origenes', 'previo', 'projects', 'range', 'respuesta', 'totals', 'visitorsFailed']);
    expect(data.totals).toMatchObject({ leads: 1, visitsDone: 2 });
  });

  it('visitas por cerrar: las del último mes que terminaron y siguen agendadas o confirmadas, la más reciente primero', async () => {
    const now = new Date('2026-12-10T15:00:00Z');
    const c = cola({
      porCerrar: { data: [{ id: 'v1', project_id: 'p1', nombre: 'Ana', inicio: '2026-12-09T13:00:00Z', fin: '2026-12-09T14:00:00Z', estado: 'confirmada' }] },
      porCerrarCount: { count: 7 },
    });
    const { admin } = setup(c.results);
    const data = await loadTablero(company, { range: '30', now });
    expect(data.porCerrar).toEqual([{ id: 'v1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', start: '2026-12-09T13:00:00Z', end: '2026-12-09T14:00:00Z', status: 'confirmada' }]);
    expect(data.porCerrarTotal).toBe(7);
    const list = admin.from.mock.results[c.at('porCerrar')].value;
    expect(admin.from.mock.calls[c.at('porCerrar')][0]).toBe('wa_visitas');
    expect(list.in).toHaveBeenCalledWith('estado', ['agendada', 'confirmada']);
    expect(list.lt).toHaveBeenCalledWith('fin', now.toISOString());
    expect(list.gte).toHaveBeenCalledWith('inicio', '2026-11-10T15:00:00.000Z');
    expect(list.order).toHaveBeenCalledWith('inicio', { ascending: false });
    expect(list.limit).toHaveBeenCalledWith(5);
  });

  it('período anterior: mismo largo justo antes; ventas cerradas = las que pasaron a Cerrado en ese período', async () => {
    const now = new Date('2026-12-10T00:00:00Z');
    const c = cola({ prevLeads: { count: 40 }, prevClosed: { count: 3 } });
    const { admin } = setup(c.results);
    const data = await loadTablero(company, { range: '7', now });
    expect(data.previo).toEqual({ leads: 40, closed: 3 });
    const prev = admin.from.mock.results[c.at('prevLeads')].value;
    const prevClosed = admin.from.mock.results[c.at('prevClosed')].value;
    expect(prev.gte).toHaveBeenCalledWith('created_at', '2026-11-26T00:00:00.000Z');
    expect(prev.lt).toHaveBeenCalledWith('created_at', '2026-12-03T00:00:00.000Z');
    expect(prev.is).toHaveBeenCalledWith('discarded_at', null);
    expect(prev.eq).not.toHaveBeenCalled();
    expect(admin.from.mock.calls[c.at('prevClosed')][0]).toBe('lead_events');
    expect(prevClosed.eq).toHaveBeenCalledWith('kind', 'etapa');
    expect(prevClosed.like).toHaveBeenCalledWith('body', '%→ Cerrado');
    expect(prevClosed.gte).toHaveBeenCalledWith('created_at', '2026-11-26T00:00:00.000Z');
    expect(prevClosed.lt).toHaveBeenCalledWith('created_at', '2026-12-03T00:00:00.000Z');
  });

  it('con "Todo" no hay período anterior y no se pide', async () => {
    const { admin } = setup(cola({}, { range: 'all' }).results);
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
    const c = cola({ oldest: { data: null, error: { message: 'boom' } } });
    setup(c.results);
    await expect(loadTablero(company, { range: '30' })).rejects.toBeTruthy();
  });
});

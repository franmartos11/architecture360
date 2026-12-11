import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({ requireProjectAccess: vi.fn(), resolveRequestedProjectId: vi.fn() }));

import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const ID = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const lead = (i: number, status = 'nuevo') => ({ id: ID(i), status, created_at: `2026-12-09T10:00:${String(i % 60).padStart(2, '0')}+00:00` });
const get = (qs = '') => GET(new Request(`http://localhost/api/admin/leads/tablero${qs}`));

function setup(results: MockResult[]) {
  vi.mocked(resolveRequestedProjectId).mockResolvedValue('p1');
  const supabase = mockSupabase({ results });
  vi.mocked(requireProjectAccess).mockResolvedValue({ supabase } as never);
  return supabase;
}
// Orden de .from() en loadBoard: 4 columnas, 4 totales, 5 chips (el último, Descartados), 5 cifras (la última, la más vieja sin contactar) y los refs.
const board = (cols: MockResult[], totals: number[], chips: number[], stats: [number, number, number, number], oldest: string | null, refs: string[]): MockResult[] => [
  ...cols, ...totals.map((count) => ({ count })), ...chips.map((count) => ({ count })),
  ...stats.map((count) => ({ count })), { data: oldest ? [{ created_at: oldest }] : [] }, { data: refs.map((ref) => ({ ref })) },
];

describe('GET /api/admin/leads/tablero', () => {
  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockReset();
    vi.mocked(resolveRequestedProjectId).mockReset();
  });

  it('pide gestor; sin acceso 401, sin proyecto 404', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue(null);
    expect((await get()).status).toBe(404);
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('p1');
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect(requireProjectAccess).toHaveBeenCalledWith('p1', expect.objectContaining({ minRole: 'gestor' }));
  });

  it('arma columnas (50 + cursor), totales, chips, cifras y refs sin repetir', async () => {
    const nuevos = Array.from({ length: 51 }, (_, i) => lead(i));
    const supabase = setup(board(
      [{ data: nuevos }, { data: [lead(60, 'contactado')] }, { data: [] }, { data: [] }],
      [120, 1, 0, 0], [121, 120, 3, 10, 4], [121, 120, 3, 7], '2026-11-01T00:00:00Z', ['remax', 'remax', 'ig'],
    ));
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.columns.nuevo.leads).toHaveLength(50);
    expect(body.columns.nuevo.nextCursor).toBe(`${nuevos[49].created_at}|${nuevos[49].id}`);
    expect(body.columns.nuevo.total).toBe(120);
    expect(body.columns.contactado).toMatchObject({ total: 1, nextCursor: null });
    expect(body.chips).toEqual({ todos: 121, sin: 120, calientes: 3, '7d': 10, descartados: 4 });
    expect(body.stats).toEqual({ total: 121, sinContactar: 120, calientes: 3, conChat: 7, masVieja: '2026-11-01T00:00:00Z' });
    expect(body.refs).toEqual(['ig', 'remax']);
    // Todo del proyecto y sin descartadas (salvo el chip Descartados, que cuenta solo esas);
    // cada columna con su etapa, de la más nueva a la más vieja.
    for (let i = 0; i < 18; i++) {
      const q = supabase.from.mock.results[i].value;
      expect(q.eq).toHaveBeenCalledWith('project_id', 'p1');
      if (i === 12) expect(q.not).toHaveBeenCalledWith('discarded_at', 'is', null);
      else expect(q.is).toHaveBeenCalledWith('discarded_at', null);
    }
    expect(supabase.from.mock.results[1].value.eq).toHaveBeenCalledWith('status', 'contactado');
    expect(supabase.from.mock.results[0].value.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(supabase.from.mock.results[0].value.limit).toHaveBeenCalledWith(51);
  });

  it('búsqueda, canal y chip van a la base; con "Sin contactar" solo se pide Nuevos', async () => {
    const supabase = setup([
      { data: [] }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 },
      { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { data: [] }, { data: [] },
    ]);
    const res = await get('?filtro=sin&q=ana&canal=__none__');
    const body = await res.json();
    const lista = supabase.from.mock.results[0].value;
    expect(lista.eq).toHaveBeenCalledWith('status', 'nuevo');
    expect(lista.is).toHaveBeenCalledWith('ref', null);
    expect(lista.or).toHaveBeenCalledWith('name.ilike.%ana%,unit_name.ilike.%ana%,phone.ilike.%ana%,email.ilike.%ana%');
    expect(body.columns.contactado).toEqual({ leads: [], nextCursor: null, total: 0 });
    // Las cifras de arriba no llevan los filtros.
    expect(supabase.from.mock.results[7].value.or).not.toHaveBeenCalled();
  });

  it('con "Descartados" las columnas traen solo las descartadas; las cifras siguen sin ellas', async () => {
    const supabase = setup(board(
      [{ data: [] }, { data: [lead(3, 'contactado')] }, { data: [] }, { data: [] }],
      [0, 1, 0, 0], [5, 2, 0, 1, 1], [5, 2, 0, 0], null, [],
    ));
    const body = await (await get('?filtro=descartados')).json();
    expect(body.columns.contactado.leads).toEqual([lead(3, 'contactado')]);
    for (const i of [0, 1, 2, 3, 4]) {
      const q = supabase.from.mock.results[i].value;
      expect(q.not).toHaveBeenCalledWith('discarded_at', 'is', null);
      expect(q.is).not.toHaveBeenCalledWith('discarded_at', null);
    }
    expect(supabase.from.mock.results[13].value.is).toHaveBeenCalledWith('discarded_at', null);
    expect(body.stats.total).toBe(5);
  });

  it('marca las cargadas que repiten persona (por teléfono)', async () => {
    const ana = { ...lead(1), phone: '3515551234', email: null };
    const results = board([{ data: [ana] }, { data: [] }, { data: [] }, { data: [] }], [1, 0, 0, 0], [1, 1, 0, 1, 0], [1, 1, 0, 0], null, []);
    const supabase = setup([...results, { data: [ana, { ...lead(2, 'cerrado'), phone: '+54 9 351 555-1234', email: null }] }]);
    const body = await (await get()).json();
    expect(body.repetidos).toEqual({ [ana.id]: 1 });
    const ultima = supabase.from.mock.results[supabase.from.mock.results.length - 1].value;
    expect(ultima.in).toHaveBeenCalledWith('project_id', ['p1']);
  });

  it('?status=&cursor= trae la página siguiente de esa columna', async () => {
    const supabase = setup([{ data: [lead(1, 'cerrado')] }]);
    const cursor = `2026-12-09T10:00:00+00:00|${ID(9)}`;
    const res = await get(`?status=cerrado&cursor=${encodeURIComponent(cursor)}&filtro=calientes`);
    expect(await res.json()).toEqual({ leads: [lead(1, 'cerrado')], nextCursor: null, repetidos: {} });
    const q = supabase.from.mock.results[0].value;
    expect(q.eq).toHaveBeenCalledWith('status', 'cerrado');
    expect(q.eq).toHaveBeenCalledWith('calificacion->>temperatura', 'caliente');
    expect(q.or).toHaveBeenCalledWith(`created_at.lt."2026-12-09T10:00:00+00:00",and(created_at.eq."2026-12-09T10:00:00+00:00",id.lt.${ID(9)})`);
  });

  it('parámetros inválidos: 400 sin tocar la base', async () => {
    const supabase = setup([]);
    for (const qs of ['?filtro=otro', '?status=perdido', '?status=nuevo&cursor=x']) {
      expect((await get(qs)).status).toBe(400);
    }
    expect(supabase.from).not.toHaveBeenCalled();
  });
});

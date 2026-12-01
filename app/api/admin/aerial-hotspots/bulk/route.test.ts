import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({
  requireProjectAccess: vi.fn(),
  resolveProjectIdFromSlide: vi.fn(),
  resolveProjectIdFromBuilding: vi.fn(),
}));

import {
  requireProjectAccess,
  resolveProjectIdFromSlide,
  resolveProjectIdFromBuilding,
} from '@/lib/supabase/require-project-access';
import { mockSupabase, jsonRequest } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const ITEM_A = { slideId: 'slide-1', buildingId: 'building-1', x: 0.5, y: 0.25, polygon: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] };
const ITEM_B = { slideId: 'slide-1', buildingId: 'building-2', x: 0.4, y: 0.6 };

describe('POST /api/admin/aerial-hotspots/bulk', () => {
  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockReset();
    vi.mocked(resolveProjectIdFromSlide).mockReset();
    vi.mocked(resolveProjectIdFromBuilding).mockReset();
  });

  it('sin items: 400 sin resolver nada', async () => {
    const res = await POST(jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', { items: [] }));
    expect(res.status).toBe(400);
    expect(resolveProjectIdFromSlide).not.toHaveBeenCalled();
  });

  it('un item mal formado (falta x): 400 sin resolver nada', async () => {
    const res = await POST(
      jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', { items: [{ slideId: 's', buildingId: 'b', y: 1 }] })
    );
    expect(res.status).toBe(400);
    expect(resolveProjectIdFromSlide).not.toHaveBeenCalled();
  });

  it('un slide de otro proyecto: rechazado con 400', async () => {
    vi.mocked(resolveProjectIdFromSlide).mockResolvedValue('project-1');
    vi.mocked(resolveProjectIdFromBuilding)
      .mockResolvedValueOnce('project-1')
      .mockResolvedValueOnce('project-2');

    const res = await POST(jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', { items: [ITEM_A, ITEM_B] }));
    expect(res.status).toBe(400);
    expect(requireProjectAccess).not.toHaveBeenCalled();
  });

  it('un edificio inexistente: 404', async () => {
    vi.mocked(resolveProjectIdFromSlide).mockResolvedValue('project-1');
    vi.mocked(resolveProjectIdFromBuilding).mockResolvedValue(null);

    const res = await POST(jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', { items: [ITEM_A] }));
    expect(res.status).toBe(404);
  });

  it('sin acceso al proyecto: 401', async () => {
    vi.mocked(resolveProjectIdFromSlide).mockResolvedValue('project-1');
    vi.mocked(resolveProjectIdFromBuilding).mockResolvedValue('project-1');
    vi.mocked(requireProjectAccess).mockResolvedValue(null);

    const res = await POST(jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', { items: [ITEM_A] }));
    expect(res.status).toBe(401);
  });

  it('error al leer los hotspots existentes: 500', async () => {
    vi.mocked(resolveProjectIdFromSlide).mockResolvedValue('project-1');
    vi.mocked(resolveProjectIdFromBuilding).mockResolvedValue('project-1');
    const supabase = mockSupabase({ results: [{ data: null, error: { message: 'boom' } }] });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', { items: [ITEM_A] }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('No se pudo completar la operación. Probá de nuevo en un rato.'); // no filtra el mensaje de la base
  });

  it('camino feliz: un item nuevo (insert) y uno existente (update), un resultado por cada uno', async () => {
    vi.mocked(resolveProjectIdFromSlide).mockResolvedValue('project-1');
    vi.mocked(resolveProjectIdFromBuilding).mockResolvedValue('project-1');
    const supabase = mockSupabase({
      results: [
        { data: [{ id: 'hotspot-existing', slide_id: 'slide-1', building_id: 'building-2' }] }, // select existentes
        { data: { id: 'hotspot-new', slide_id: 'slide-1', building_id: 'building-1' } }, // insert de ITEM_A
        { data: { id: 'hotspot-existing', slide_id: 'slide-1', building_id: 'building-2' } }, // update de ITEM_B
      ],
    });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', { items: [ITEM_A, ITEM_B] }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.results).toEqual([
      { slideId: 'slide-1', buildingId: 'building-1', variant: 'desktop', success: true, data: { id: 'hotspot-new', slide_id: 'slide-1', building_id: 'building-1' }, error: null },
      { slideId: 'slide-1', buildingId: 'building-2', variant: 'desktop', success: true, data: { id: 'hotspot-existing', slide_id: 'slide-1', building_id: 'building-2' }, error: null },
    ]);
  });

  it('foto para celular: la misma torre ya marcada en la de siempre se inserta aparte, sin pisarla', async () => {
    vi.mocked(resolveProjectIdFromSlide).mockResolvedValue('project-1');
    vi.mocked(resolveProjectIdFromBuilding).mockResolvedValue('project-1');
    const supabase = mockSupabase({
      results: [
        { data: [{ id: 'hotspot-pc', slide_id: 'slide-1', building_id: 'building-1' }] }, // sin variant: base sin actualizar = de siempre
        { data: { id: 'hotspot-celu', slide_id: 'slide-1', building_id: 'building-1', variant: 'mobile' } },
      ],
    });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', { items: [{ ...ITEM_A, variant: 'mobile' }] }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.results[0]).toMatchObject({ variant: 'mobile', success: true, data: { id: 'hotspot-celu' } });
    const writes = supabase.from.mock.results.map(r => r.value);
    expect(writes.some(w => w.update.mock.calls.length > 0)).toBe(false);
    expect(writes.flatMap(w => w.insert.mock.calls)[0][0]).toMatchObject({ slide_id: 'slide-1', building_id: 'building-1', variant: 'mobile' });
  });

  it('uno de los items falla al escribir: el otro se guarda igual y cada uno informa su resultado', async () => {
    vi.mocked(resolveProjectIdFromSlide).mockResolvedValue('project-1');
    vi.mocked(resolveProjectIdFromBuilding).mockResolvedValue('project-1');
    const supabase = mockSupabase({
      results: [
        { data: [] }, // select existentes: ninguno todavía
        { data: null, error: { message: 'insert failed' } }, // insert de ITEM_A falla
        { data: { id: 'hotspot-new-2', slide_id: 'slide-1', building_id: 'building-2' } }, // insert de ITEM_B ok
      ],
    });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', { items: [ITEM_A, ITEM_B] }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.results[0]).toEqual({ slideId: 'slide-1', buildingId: 'building-1', variant: 'desktop', success: false, data: null, error: 'No se pudo guardar' }); // sin el mensaje de la base
    expect(body.results[1]).toEqual({ slideId: 'slide-1', buildingId: 'building-2', variant: 'desktop', success: true, data: { id: 'hotspot-new-2', slide_id: 'slide-1', building_id: 'building-2' }, error: null });
  });
});

describe('POST /api/admin/aerial-hotspots/bulk: validación de forma y topes', () => {
  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockReset();
    vi.mocked(resolveProjectIdFromSlide).mockReset();
    vi.mocked(resolveProjectIdFromBuilding).mockReset();
  });
  const item = { slideId: 's1', buildingId: 'b1', x: 10, y: 20 };

  it.each([
    ['más de 200 items', { items: Array(201).fill(item) }],
    ['un polígono de más de 500 puntos', { items: [{ ...item, polygon: Array(501).fill({ x: 1, y: 1 }) }] }],
    ['coordenadas absurdas', { items: [{ ...item, x: 1e12 }] }],
    ['un polígono mal formado', { items: [{ ...item, polygon: [[0, 0]] }] }],
  ])('400 con %s, antes de resolver nada', async (_n, body) => {
    const res = await POST(jsonRequest('http://localhost/api/admin/aerial-hotspots/bulk', body));
    expect(res.status).toBe(400);
    expect(resolveProjectIdFromSlide).not.toHaveBeenCalled();
  });

  it('un body que no es JSON: 400', async () => {
    expect((await POST(new Request('http://localhost/api/admin/aerial-hotspots/bulk', { method: 'POST', body: '{roto' }))).status).toBe(400);
  });
});

import { describe, it, expect } from 'vitest';
import type { Room, TourData, UnitLevel } from '@/types';
import { buildMiniMap, buildTourSteps, shortLevelLabel, roomViewNodes, normalizeDegrees, BASE_LEVEL } from './tour-minimap';

const LABELS = { base: 'Planta baja', baseShort: 'PB' };
const square = (x: number, y: number, s = 20) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];
const node = (id: string, extra: Partial<TourData['nodes'][number]> = {}) => ({ id, name: id, imageUrl: `https://a.com/${id}.jpg`, ...extra });

const baseRooms: Room[] = [
  { id: 'living', name: 'Living', polygon: square(0, 0), tourNodeId: 'n-living' },
  { id: 'cocina', name: 'Cocina', polygon: square(50, 50), tourNodeId: 'n-cocina' },
  { id: 'bano', name: 'Baño', polygon: square(70, 0) }, // sin 360: no se dibuja
];
const upper: UnitLevel[] = [
  { id: 'piso-1', label: 'Planta alta', planImage: 'https://a.com/pa.png', rooms: [
    { id: 'bano', name: 'Baño PA', polygon: square(10, 10), tourNodeId: 'n-bano-pa' },
  ] },
];
const tour: TourData = {
  initialNodeId: 'n-living',
  nodes: [
    node('n-living', { viewLabel: 'Mesa' }),
    node('n-cocina', { planPoint: { x: 55, y: 60, heading: 450 } }),
    node('n-living-2', { roomId: 'living', viewLabel: 'Sillón', planPoint: { x: 5, y: 5, heading: 90 } }),
    node('n-bano-pa'),
    node('n-suelto'),
  ],
};

describe('buildMiniMap', () => {
  it('devuelve null sin recorrido o sin planos', () => {
    expect(buildMiniMap({ roomPlanImage: 'x', rooms: baseRooms }, undefined, LABELS)).toBeNull();
    expect(buildMiniMap({ rooms: baseRooms }, tour, LABELS)).toBeNull();
  });

  it('arma una planta por plano con los ambientes vinculados a 360', () => {
    const m = buildMiniMap({ roomPlanImage: 'https://a.com/pb.png', rooms: baseRooms, levels: upper }, tour, LABELS)!;
    expect(m.floors.map(f => [f.key, f.short])).toEqual([[BASE_LEVEL, 'PB'], ['piso-1', 'PA']]);
    expect(m.floors[0].rooms.map(r => r.id)).toEqual(['living', 'cocina']);
    expect(m.floors[0].rooms[0].nodeIds).toEqual(['n-living', 'n-living-2']);
  });

  it('ubica cada vista: planPoint si existe, si no la principal al centro del ambiente', () => {
    const m = buildMiniMap({ roomPlanImage: 'https://a.com/pb.png', rooms: baseRooms }, tour, LABELS)!;
    const byId = Object.fromEntries(m.floors[0].markers.map(mk => [mk.nodeId, mk]));
    expect(byId['n-living']).toMatchObject({ x: 10, y: 10, heading: null });
    expect(byId['n-living-2']).toMatchObject({ x: 5, y: 5, heading: 90 });
    expect(byId['n-cocina']).toMatchObject({ x: 55, y: 60, heading: 90 });
  });

  it('indexa cada nodo con su planta, ambiente y número de vista', () => {
    const m = buildMiniMap({ roomPlanImage: 'https://a.com/pb.png', rooms: baseRooms, levels: upper }, tour, LABELS)!;
    expect(m.nodes['n-living-2']).toEqual({ floorKey: BASE_LEVEL, roomId: 'living', roomName: 'Living', index: 1, count: 2, label: 'Sillón' });
    expect(m.nodes['n-bano-pa'].floorKey).toBe('piso-1');
    expect(m.nodes['n-suelto']).toBeUndefined();
  });

  it('una vista extra con roomLevel de otra planta no se cuela en un ambiente con el mismo id', () => {
    const t: TourData = { initialNodeId: 'n-bano-pa', nodes: [node('n-bano-pa'), node('n-bano-pa-2', { roomId: 'bano', roomLevel: 'piso-1' })] };
    const rooms: Room[] = [{ id: 'bano', name: 'Baño PB', polygon: square(0, 0), tourNodeId: undefined }];
    const m = buildMiniMap({ roomPlanImage: 'https://a.com/pb.png', rooms, levels: upper }, t, LABELS)!;
    expect(m.floors.map(f => f.key)).toEqual(['piso-1']);
    expect(m.floors[0].rooms[0].nodeIds).toEqual(['n-bano-pa', 'n-bano-pa-2']);
  });

  it('descarta ubicaciones fuera del plano', () => {
    const t: TourData = { initialNodeId: 'a', nodes: [node('a', { planPoint: { x: 140, y: 10 } })] };
    const rooms: Room[] = [{ id: 'r', name: 'R', polygon: square(0, 0), tourNodeId: 'a' }];
    const m = buildMiniMap({ roomPlanImage: 'p', rooms }, t, LABELS)!;
    expect(m.floors[0].markers[0]).toMatchObject({ x: 10, y: 10 });
  });

  it('un ambiente sin delimitar solo aparece si tiene una vista ubicada', () => {
    const t: TourData = { initialNodeId: 'a', nodes: [node('a'), node('b', { planPoint: { x: 30, y: 30 } })] };
    const rooms: Room[] = [
      { id: 'r1', name: 'Sin nada', tourNodeId: 'a' },
      { id: 'r2', name: 'Ubicada', tourNodeId: 'b' },
    ];
    const m = buildMiniMap({ roomPlanImage: 'p', rooms }, t, LABELS)!;
    expect(m.floors[0].rooms.map(r => r.id)).toEqual(['r2']);
  });
});

describe('helpers', () => {
  it('shortLevelLabel', () => {
    expect(shortLevelLabel('Planta alta')).toBe('PA');
    expect(shortLevelLabel('Piso 2')).toBe('P2');
    expect(shortLevelLabel('  ')).toBe('?');
  });

  it('normalizeDegrees', () => {
    expect(normalizeDegrees(-90)).toBe(270);
    expect(normalizeDegrees(720)).toBe(0);
  });

  it('roomViewNodes: principal primero y extras de esa planta', () => {
    const views = roomViewNodes(tour, baseRooms[0], BASE_LEVEL);
    expect(views.map(n => n.id)).toEqual(['n-living', 'n-living-2']);
    expect(roomViewNodes(tour, { id: 'living', tourNodeId: undefined }, 'piso-1')).toEqual([]);
  });
});

describe('buildTourSteps', () => {
  it('agrupa por planta y ambiente y deja las vistas sueltas al final', () => {
    const m = buildMiniMap({ roomPlanImage: 'https://a.com/pb.png', rooms: baseRooms, levels: upper }, tour, LABELS)!;
    const steps = buildTourSteps(m, tour.nodes);
    expect(steps.floors.map(f => f.key)).toEqual([BASE_LEVEL, 'piso-1', null]);
    expect(steps.floors[0].groups.map(g => g.nodeIds)).toEqual([['n-living', 'n-living-2'], ['n-cocina']]);
    expect(steps.order).toEqual(['n-living', 'n-living-2', 'n-cocina', 'n-bano-pa', 'n-suelto']);
  });
});

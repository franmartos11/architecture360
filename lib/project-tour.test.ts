import { describe, it, expect } from 'vitest';
import {
  buildProjectTour,
  visibleChapters,
  typologyKey,
  chapterStartNode,
  resolveTourEntry,
  typologyUnitsHref,
  tourStops,
  chapterSteps,
  chapterRooms,
  stopIndex,
  sceneKey,
  splitSceneKey,
  mergeChapterTours,
  prefixMiniMap,
  toChapterView,
  type ProjectTourSource,
  type TourChapter,
  type ChapterView,
} from './project-tour';
import type { Building, TourData, Unit, ProjectTourSettings } from '@/types';

const tour = (prefix: string, n: number, initial?: string): TourData => ({
  initialNodeId: initial ?? `${prefix}-1`,
  nodes: Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i + 1}`, name: `${prefix} ${i + 1}`, imageUrl: `https://a.com/${prefix}-${i + 1}.jpg` })),
});

let seq = 0;
function unit(o: Partial<Unit> & { nodes?: number }): Unit {
  seq += 1;
  const id = o.id ?? `U${seq}`;
  const { nodes, ...rest } = o;
  return {
    id,
    dbId: `db-${id}-${seq}`,
    name: id,
    modelName: 'Studio',
    buildingId: 'torre-a',
    floorId: 'f1',
    floor: 1,
    type: 'departamento',
    totalArea: 40,
    innerArea: 40,
    balconyArea: 0,
    externalArea: 0,
    bedrooms: 1,
    bathrooms: 1,
    hasServiceRoom: false,
    status: 'available',
    tourData: nodes ? tour(id, nodes) : undefined,
    ...rest,
  } as Unit;
}

const building = (id: string, name: string, amenities?: TourData): Building =>
  ({ id, name, floors: [], totalFloors: 1, amenitiesTour: amenities }) as Building;

function project(o: Partial<ProjectTourSource> = {}): ProjectTourSource {
  return {
    commonAreasTour: undefined,
    buildings: [building('torre-a', 'Torre A')],
    units: [],
    projectType: 'edificio',
    saleMode: 'venta',
    projectTourSettings: null,
    ...o,
  } as ProjectTourSource;
}

const ids = (cs: TourChapter[]) => cs.map(c => c.id);

describe('buildProjectTour', () => {
  it('orders common, amenities by building, then typologies by area', () => {
    const p = project({
      commonAreasTour: tour('c', 2),
      buildings: [building('torre-a', 'Torre A', tour('am', 2))],
      units: [
        unit({ modelName: 'Dos Amb', totalArea: 52, nodes: 2 }),
        unit({ modelName: 'Studio', totalArea: 35, nodes: 2 }),
      ],
    });
    const cs = buildProjectTour(p);
    expect(ids(cs)).toEqual(['espacios-comunes', 'amenities-torre-a', 'studio', 'dos-amb']);
    expect(cs.map(c => c.title)).toEqual(['Espacios comunes', 'Amenities', 'Studio', 'Dos Amb']);
    expect(cs.map(c => c.kind)).toEqual(['common', 'amenities', 'typology', 'typology']);
  });

  it('uses the given labels', () => {
    const p = project({ commonAreasTour: tour('c', 1), buildings: [building('torre-a', 'Torre A', tour('am', 1))] });
    expect(buildProjectTour(p, { common: 'Common areas', amenities: 'Amenities' }).map(c => c.title)).toEqual(['Common areas', 'Amenities']);
  });

  it('one building: typology title has no tower; two buildings: "Studio · Torre B" and ids prefixed', () => {
    const two = project({
      buildings: [building('torre-a', 'Torre A', tour('a', 1)), building('torre-b', 'Torre B', tour('b', 1))],
      units: [unit({ buildingId: 'torre-a', nodes: 1 }), unit({ buildingId: 'torre-b', nodes: 1 })],
    });
    const cs = buildProjectTour(two);
    expect(ids(cs)).toEqual(['amenities-torre-a', 'amenities-torre-b', 'torre-a-studio', 'torre-b-studio']);
    expect(cs.map(c => c.title)).toEqual(['Amenities · Torre A', 'Amenities · Torre B', 'Studio · Torre A', 'Studio · Torre B']);
    expect(cs[2].buildingId).toBe('torre-a');
  });

  it('groups by trimmed lowercase modelName and shows the original', () => {
    const p = project({ units: [unit({ modelName: ' Studio', nodes: 1 }), unit({ modelName: 'studio ', nodes: 1 })] });
    const cs = buildProjectTour(p);
    expect(cs).toHaveLength(1);
    expect(cs[0].typology?.candidates).toHaveLength(2);
    expect(cs[0].typology?.key).toBe(typologyKey('torre-a', 'studio'));
  });

  it('unit without modelName is its own chapter titled with its code', () => {
    const p = project({ units: [unit({ id: '3B', modelName: '  ', nodes: 1 }), unit({ id: '4B', modelName: '', nodes: 1 })] });
    const cs = buildProjectTour(p);
    expect(cs.map(c => c.title).sort()).toEqual(['3B', '4B']);
  });

  it('drops typologies with no available unit when showStatus; keeps them when not', () => {
    const units = [unit({ status: 'sold', nodes: 1 })];
    expect(buildProjectTour(project({ units }))).toHaveLength(0);
    expect(buildProjectTour(project({ units, saleMode: 'showcase' }))).toHaveLength(1);
  });

  it('available counts units without tour too', () => {
    const p = project({ units: [unit({ status: 'sold', nodes: 1 }), unit({ status: 'available' }), unit({ status: 'available' })] });
    const cs = buildProjectTour(p);
    expect(cs).toHaveLength(1);
    expect(cs[0].typology?.available).toBe(2);
  });

  it('no typology chapters for land projects (unitIsLand)', () => {
    const p = project({ projectType: 'loteo', units: [unit({ nodes: 1 })] });
    expect(buildProjectTour(p)).toHaveLength(0);
  });

  it('auto representative prefers ready minimap, then more nodes, then lower floor, then code', () => {
    const ready = unit({ id: 'R', nodes: 1, floor: 5 });
    ready.roomPlanImage = 'https://a.com/plan.jpg';
    ready.rooms = [{ id: 'living', name: 'Living', polygon: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], tourNodeId: 'R-1' }];
    const many = unit({ id: 'M', nodes: 4, floor: 1 });
    expect(buildProjectTour(project({ units: [many, ready] }))[0].typology?.unit.id).toBe('R');

    const a = unit({ id: 'B2', nodes: 2, floor: 3 });
    const b = unit({ id: 'A3', nodes: 3, floor: 9 });
    expect(buildProjectTour(project({ units: [a, b] }))[0].typology?.unit.id).toBe('A3');

    const low = unit({ id: 'Z1', nodes: 2, floor: 1 });
    const high = unit({ id: 'A9', nodes: 2, floor: 9 });
    expect(buildProjectTour(project({ units: [high, low] }))[0].typology?.unit.id).toBe('Z1');

    const x = unit({ id: 'B', nodes: 2, floor: 1 });
    const y = unit({ id: 'A', nodes: 2, floor: 1 });
    const t = buildProjectTour(project({ units: [x, y] }))[0].typology!;
    expect(t.unit.id).toBe('A');
    expect(t.autoUnitDbId).toBe(y.dbId);
    expect(t.candidates.map(u => u.id)).toEqual(['A', 'B']);
  });

  it('settings representative wins only if it is a candidate dbId', () => {
    const a = unit({ id: 'A', nodes: 3 });
    const b = unit({ id: 'B', nodes: 1 });
    const noTour = unit({ id: 'C' });
    const key = typologyKey('torre-a', 'Studio');
    const pick = (dbId: string) => buildProjectTour(project({ units: [a, b, noTour], projectTourSettings: { representatives: { [key]: dbId } } }))[0].typology!;
    expect(pick(b.dbId).unit.id).toBe('B');
    expect(pick(b.dbId).autoUnitDbId).toBe(a.dbId);
    expect(pick(noTour.dbId).unit.id).toBe('A');
    expect(pick('gone').unit.id).toBe('A');
  });

  it('same unit code in two towers keeps distinct chapters and representatives', () => {
    const ua = unit({ id: '101', buildingId: 'torre-a', nodes: 1 });
    const ub = unit({ id: '101', buildingId: 'torre-b', nodes: 2 });
    const settings: ProjectTourSettings = { representatives: { [typologyKey('torre-b', 'Studio')]: ub.dbId } };
    const cs = buildProjectTour(project({ buildings: [building('torre-a', 'Torre A'), building('torre-b', 'Torre B')], units: [ua, ub], projectTourSettings: settings }));
    expect(ids(cs)).toEqual(['torre-a-studio', 'torre-b-studio']);
    expect(cs[0].typology?.unit.dbId).toBe(ua.dbId);
    expect(cs[1].typology?.unit.dbId).toBe(ub.dbId);
  });

  it('colliding slugs get -2 suffix, including a typology named "Espacios comunes"', () => {
    const p = project({
      commonAreasTour: tour('c', 1),
      units: [
        unit({ modelName: 'Dúplex A', totalArea: 80, nodes: 1 }),
        unit({ modelName: 'Duplex-A', totalArea: 90, nodes: 1 }),
        unit({ modelName: 'Espacios comunes', totalArea: 100, nodes: 1 }),
      ],
    });
    expect(ids(buildProjectTour(p))).toEqual(['espacios-comunes', 'duplex-a', 'duplex-a-2', 'espacios-comunes-2']);
  });

  it('tour with zero nodes yields no chapter; chapterStartNode falls back to nodes[0]', () => {
    const p = project({ commonAreasTour: { initialNodeId: 'x', nodes: [] }, units: [unit({ tourData: { initialNodeId: 'x', nodes: [] } })] });
    expect(buildProjectTour(p)).toHaveLength(0);
    expect(chapterStartNode(tour('c', 2, 'gone'))).toBe('c-1');
    expect(chapterStartNode(tour('c', 2, 'c-2'))).toBe('c-2');
  });

  it('hidden chapters are returned with hidden: true and excluded by visibleChapters', () => {
    const p = project({ commonAreasTour: tour('c', 1), units: [unit({ nodes: 1 })], projectTourSettings: { hidden: ['studio'] } });
    const cs = buildProjectTour(p);
    expect(cs.map(c => c.hidden)).toEqual([false, true]);
    expect(ids(visibleChapters(cs))).toEqual(['espacios-comunes']);
  });
});

describe('resolveTourEntry', () => {
  const p = project({
    commonAreasTour: tour('c', 2),
    buildings: [building('torre-a', 'Torre A', tour('am', 2))],
    units: [unit({ nodes: 2, id: 'S' })],
    projectTourSettings: { hidden: ['amenities-torre-a'] },
  });
  const all = buildProjectTour(p);

  it('full by default, first visible chapter, no node', () => {
    const e = resolveTourEntry(all, {})!;
    expect(e.mode).toBe('full');
    expect(ids(e.chapters)).toEqual(['espacios-comunes', 'studio']);
    expect(e.chapterId).toBe('espacios-comunes');
    expect(e.nodeId).toBeUndefined();
  });

  it('capitulo + escena in full mode', () => {
    expect(resolveTourEntry(all, { capitulo: 'studio', escena: 'S-2' })).toMatchObject({ mode: 'full', chapterId: 'studio', nodeId: 'S-2' });
  });

  it('a hidden capitulo opens alone', () => {
    const e = resolveTourEntry(all, { capitulo: 'amenities-torre-a' })!;
    expect(e.mode).toBe('single');
    expect(ids(e.chapters)).toEqual(['amenities-torre-a']);
  });

  it('embed=true&focus=<common node> opens the common chapter alone at that node', () => {
    expect(resolveTourEntry(all, { embed: 'true', focus: 'c-2' })).toMatchObject({ mode: 'single', chapterId: 'espacios-comunes', nodeId: 'c-2' });
  });

  it('focus without embed keeps the full tour on common areas', () => {
    expect(resolveTourEntry(all, { focus: 'c-2' })).toMatchObject({ mode: 'full', chapterId: 'espacios-comunes', nodeId: 'c-2' });
  });

  it('unknown capitulo opens the first visible chapter', () => {
    expect(resolveTourEntry(all, { capitulo: 'vendida' })).toMatchObject({ mode: 'full', chapterId: 'espacios-comunes' });
  });

  it('escena missing in the chapter gives no node', () => {
    expect(resolveTourEntry(all, { capitulo: 'studio', escena: 'gone' })!.nodeId).toBeUndefined();
  });

  it('all hidden: null without params, single with capitulo', () => {
    const hiddenAll = all.map(c => ({ ...c, hidden: true }));
    expect(resolveTourEntry(hiddenAll, {})).toBeNull();
    expect(resolveTourEntry(hiddenAll, { embed: 'true' })).toBeNull();
    expect(resolveTourEntry(hiddenAll, { capitulo: 'studio' })).toMatchObject({ mode: 'single', chapterId: 'studio' });
  });

  it('embed without target uses the first visible chapter', () => {
    expect(resolveTourEntry(all, { embed: 'true' })).toMatchObject({ mode: 'single', chapterId: 'espacios-comunes' });
  });
});

describe('typologyUnitsHref', () => {
  it('encodes modelName and adds edificio only with multiTower', () => {
    const t = buildProjectTour(project({ units: [unit({ modelName: 'Studio Balcón A', nodes: 1 })] }))[0].typology!;
    expect(typologyUnitsHref('/proyecto/x', t, false)).toBe('/proyecto/x/unidades?modelo=Studio%20Balc%C3%B3n%20A');
    expect(typologyUnitsHref('/proyecto/x', t, true)).toBe('/proyecto/x/unidades?modelo=Studio%20Balc%C3%B3n%20A&edificio=torre-a');
  });

  it('adds estado=available only when asked (project shows sale status)', () => {
    const t = buildProjectTour(project({ units: [unit({ modelName: 'Studio', nodes: 1 })] }))[0].typology!;
    expect(typologyUnitsHref('/proyecto/x', t, false, true)).toBe('/proyecto/x/unidades?modelo=Studio&estado=available');
  });

  it('typologyUnitsHref usa unitsListHref cuando viene (salvo una unidad sin tipología, que va a su ficha)', () => {
    const t = buildProjectTour(project({ units: [unit({ modelName: 'Studio', nodes: 1 })] }))[0].typology!;
    expect(typologyUnitsHref('/proyecto/x', t, true, true, '/proyecto/x/edificio/torre-a')).toBe('/proyecto/x/edificio/torre-a');
    const sinModelo = buildProjectTour(project({ units: [unit({ id: '3 B', modelName: '', nodes: 1 })] }))[0].typology!;
    expect(typologyUnitsHref('/proyecto/x', sinModelo, true, true, '/proyecto/x/edificio/torre-a')).toBe('/proyecto/x/edificio/torre-a/unidad/3%20B');
  });

  it('a unit without typology name links to its own page (the list filter by modelo would be empty)', () => {
    const t = buildProjectTour(project({ units: [unit({ id: '3 B', modelName: '', nodes: 1 })] }))[0].typology!;
    expect(typologyUnitsHref('/proyecto/x', t, true, true)).toBe('/proyecto/x/edificio/torre-a/unidad/3%20B');
  });
});

describe('toChapterView', () => {
  const labels = { base: 'Planta baja', baseShort: 'PB' };

  it('converts unit orientation like Tour360Tab and builds unitsHref', () => {
    const u = unit({ id: 'S1', modelName: 'Studio', nodes: 1, orientationDegrees: 90 });
    u.roomPlanImage = 'https://a.com/plan.jpg';
    u.rooms = [{ id: 'living', name: 'Living', polygon: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], tourNodeId: 'S1-1' }];
    const p = project({ buildings: [building('torre-a', 'Torre A'), building('torre-b', 'Torre B')], units: [u] });
    const c = buildProjectTour(p)[0];
    const v = toChapterView(c, { project: p as never, basePath: '/proyecto/x', miniMapLabels: labels });
    expect(v.orientationDegrees).toBe(270);
    // Venta muestra estado: el link lleva a las disponibles, como dice el contador.
    // Con varias torres, la torre va aparte: el visor muestra "Torre A" con la etiqueta "Studio".
    expect(v.typology).toEqual({ modelName: 'Studio', available: 1, unitsHref: '/proyecto/x/unidades?modelo=Studio&edificio=torre-a&estado=available', tower: 'Torre A' });
    expect(v.miniMap?.floors[0].label).toBe('Planta baja');
    expect(v).toMatchObject({ id: 'torre-a-studio', kind: 'typology', title: 'Studio · Torre A' });
  });

  it('gives common the project orientation and amenities its building orientation', () => {
    const b = { ...building('torre-a', 'Torre A', tour('am', 1)), tourOrientationDegrees: 45 } as Building;
    const p = { ...project({ commonAreasTour: tour('c', 1), buildings: [b] }), tourOrientationDegrees: 120 };
    const [common, amen] = buildProjectTour(p);
    const ctx = { project: p as never, basePath: '', miniMapLabels: labels };
    const cv = toChapterView(common, ctx);
    expect(cv.orientationDegrees).toBe(120);
    expect(cv.miniMap).toBeUndefined();
    expect(cv.typology).toBeUndefined();
    expect(toChapterView(amen, ctx).orientationDegrees).toBe(45);
  });

  it('a typology says its lowest price among the available units, and only if the project shows prices', () => {
    const units = [
      unit({ modelName: 'Studio', nodes: 1, price: 150000, currency: 'USD' }),
      unit({ modelName: 'Studio', price: 120000, currency: 'USD' }),
      unit({ modelName: 'Studio', price: 90000, currency: 'USD', status: 'sold' }),
      unit({ modelName: 'Studio' }),
    ];
    const ctx = (p: ProjectTourSource) => ({ project: p as never, basePath: '', miniMapLabels: labels });
    const sale = project({ units });
    expect(toChapterView(buildProjectTour(sale)[0], ctx(sale)).typology?.fromPrice).toEqual({ amount: 120000, currency: 'USD' });
    // Sin estado (vidriera) cuentan todas, pero tampoco se muestran precios.
    const showcase = project({ units, saleMode: 'showcase' });
    expect(toChapterView(buildProjectTour(showcase)[0], ctx(showcase)).typology?.fromPrice).toBeUndefined();
    // Sin ningún precio cargado no hay "desde".
    const unpriced = project({ units: [unit({ modelName: 'Studio', nodes: 1 })] });
    expect(toChapterView(buildProjectTour(unpriced)[0], ctx(unpriced)).typology?.fromPrice).toBeUndefined();
  });

  it('one tower: no tower apart (the title is already the typology)', () => {
    const p = project({ units: [unit({ modelName: 'Studio', nodes: 1 })] });
    expect(toChapterView(buildProjectTour(p)[0], { project: p as never, basePath: '', miniMapLabels: labels }).typology?.tower).toBeUndefined();
  });

  it('unit without orientation gives no sun', () => {
    const p = project({ units: [unit({ nodes: 1 })] });
    expect(toChapterView(buildProjectTour(p)[0], { project: p as never, basePath: '', miniMapLabels: labels }).orientationDegrees).toBeUndefined();
  });
});

describe('tourStops', () => {
  const tour = (p: string, n: number): TourData => ({
    initialNodeId: `${p}-1`,
    nodes: Array.from({ length: n }, (_, i) => ({ id: `${p}-${i + 1}`, name: `${p.toUpperCase()} ${i + 1}`, imageUrl: `${p}${i}.jpg` })),
  });
  const views: ChapterView[] = [
    { id: 'comunes', kind: 'common', title: 'Comunes', tour: tour('c', 2) },
    { id: 'am', kind: 'amenities', title: 'Amenities', tour: tour('a', 1) },
  ];

  it('lines up every view of every chapter in tour order', () => {
    expect(tourStops(views).map(s => [s.chapterIndex, s.nodeId, s.name])).toEqual([
      [0, 'c-1', 'C 1'],
      [0, 'c-2', 'C 2'],
      [1, 'a-1', 'A 1'],
    ]);
  });

  it('follows the minimap order when the chapter has one', () => {
    const withMap: ChapterView = {
      ...views[0],
      miniMap: { floors: [{ key: 'pb', label: 'PB', short: 'PB', rooms: [{ id: 'r', name: 'R', nodeIds: ['c-2'] }] }], nodes: { 'c-2': {} } } as unknown as ChapterView['miniMap'],
    };
    expect(chapterSteps(withMap)).toEqual(['c-2', 'c-1']);
  });

  it('each stop knows its room and its place in it', () => {
    const named: ChapterView = { id: 'u', kind: 'typology', title: 'U', tour: { initialNodeId: 'a', nodes: [
      { id: 'a', name: 'Living', imageUrl: 'a.jpg' },
      { id: 'b', name: 'Cocina', imageUrl: 'b.jpg' },
      { id: 'c', name: 'living ', imageUrl: 'c.jpg' },
    ] } };
    expect(tourStops([named]).map(s => [s.nodeId, s.room, s.view, s.views])).toEqual([
      ['a', 0, 0, 2],
      ['c', 0, 1, 2],
      ['b', 1, 0, 1],
    ]);
  });

  it('stopIndex finds the current stop, falling back to the chapter start', () => {
    const stops = tourStops(views);
    expect(stopIndex(stops, 'comunes', 'c-2')).toBe(1);
    expect(stopIndex(stops, 'am', 'nope')).toBe(2);
  });
});

describe('chapterRooms', () => {
  const node = (id: string, name: string) => ({ id, name, imageUrl: `${id}.jpg` });
  const chapter = (nodes: { id: string; name: string; imageUrl: string }[], miniMap?: ChapterView['miniMap']): ChapterView => ({
    id: 'x', kind: 'typology', title: 'X', tour: { initialNodeId: nodes[0].id, nodes }, miniMap,
  });

  it('without a plan, views with the same name are one room with several views, in order of first appearance', () => {
    const rooms = chapterRooms(chapter([node('a', 'Living'), node('b', 'Cocina'), node('c', ' living')]));
    expect(rooms).toEqual([
      { name: 'Living', floor: null, nodeIds: ['a', 'c'] },
      { name: 'Cocina', floor: null, nodeIds: ['b'] },
    ]);
  });

  it('without any real name, all the views are one unnamed room (no "Panorama2" for a title)', () => {
    expect(chapterRooms(chapter([node('p2', 'Panorama2'), node('p1', 'Panorama1')]))).toEqual([
      { name: null, floor: null, nodeIds: ['p2', 'p1'] },
    ]);
  });

  it('with a plan: its rooms by floor first, then the loose views by name, and file names together at the end', () => {
    const miniMap = {
      floors: [
        { key: 'base', label: 'Planta baja', short: 'PB', planImage: 'pb.png', markers: [], rooms: [{ id: 'liv', name: 'Living Comedor', polygon: null, nodeIds: ['l1', 'l2'] }] },
        { key: 'pa', label: 'Planta alta', short: 'PA', planImage: 'pa.png', markers: [], rooms: [{ id: 'pz', name: 'Pieza', polygon: null, nodeIds: ['z1'] }] },
      ],
      nodes: Object.fromEntries(['l1', 'l2', 'z1'].map(id => [id, {}])),
    } as unknown as ChapterView['miniMap'];
    const rooms = chapterRooms(chapter([
      node('l1', 'Living'), node('p15', 'Panorama15'), node('t', 'Toilette'), node('l2', 'Living 2'),
      node('s1', 'Pasillo'), node('z1', 'Pieza'), node('p3', 'panorama 3'), node('s2', 'pasillo'),
    ], miniMap));
    expect(rooms).toEqual([
      { name: 'Living Comedor', floor: { key: 'base', label: 'Planta baja', short: 'PB' }, nodeIds: ['l1', 'l2'] },
      { name: 'Pieza', floor: { key: 'pa', label: 'Planta alta', short: 'PA' }, nodeIds: ['z1'] },
      { name: 'Toilette', floor: null, nodeIds: ['t'] },
      { name: 'Pasillo', floor: null, nodeIds: ['s1', 's2'] },
      { name: null, floor: null, nodeIds: ['p15', 'p3'] },
    ]);
    // Anterior / Siguiente recorren ambiente por ambiente.
    expect(chapterSteps(chapter([node('l1', 'Living'), node('p15', 'Panorama15'), node('t', 'Toilette'), node('l2', 'L2'), node('z1', 'Pieza')], miniMap)))
      .toEqual(['l1', 'l2', 'z1', 't', 'p15']);
  });

  it('a loose view named like a room of the plan joins that room (no second "Cocina" in the list)', () => {
    const miniMap = {
      floors: [
        { key: 'base', label: 'Planta baja', short: 'PB', planImage: 'pb.png', markers: [], rooms: [{ id: 'co', name: 'Cocina', polygon: null, nodeIds: ['c1'] }] },
      ],
      nodes: { c1: {} },
    } as unknown as ChapterView['miniMap'];
    const rooms = chapterRooms(chapter([node('c1', 'Cocina'), node('t', 'Toilette'), node('c2', ' cocina ')], miniMap));
    expect(rooms).toEqual([
      { name: 'Cocina', floor: { key: 'base', label: 'Planta baja', short: 'PB' }, nodeIds: ['c1', 'c2'] },
      { name: 'Toilette', floor: null, nodeIds: ['t'] },
    ]);
  });
});

describe('one viewer for the whole tour', () => {
  const views: ChapterView[] = [
    {
      id: 'comunes', kind: 'common', title: 'Comunes',
      tour: {
        initialNodeId: 'b',
        nodes: [
          { id: 'a', name: 'A', imageUrl: 'a.jpg', linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'b' }] },
          { id: 'b', name: 'B', imageUrl: 'b.jpg' },
        ],
      },
    },
    { id: 'am', kind: 'amenities', title: 'Amenities', tour: { initialNodeId: 'a', nodes: [{ id: 'a', name: 'A2', imageUrl: 'a2.jpg' }] } },
  ];

  it('sceneKey and splitSceneKey go back and forth', () => {
    expect(splitSceneKey(sceneKey('am', 'living-1'))).toEqual({ chapterId: 'am', nodeId: 'living-1' });
    expect(splitSceneKey('suelto')).toBeNull();
  });

  it('mergeChapterTours keeps every scene apart by chapter, hotspots included', () => {
    const merged = mergeChapterTours(views);
    expect(merged.nodes.map(n => n.id)).toEqual(['comunes::a', 'comunes::b', 'am::a']);
    expect(merged.nodes[0].linkHotspots?.[0].targetNodeId).toBe('comunes::b');
    expect(merged.initialNodeId).toBe('comunes::b');
    expect(merged.nodes[2].name).toBe('A2');
  });

  it('prefixMiniMap renames every node reference of the plan', () => {
    const model = {
      floors: [{ key: 'pb', label: 'PB', short: 'PB', planImage: 'p.png', rooms: [{ id: 'r', name: 'R', polygon: null, nodeIds: ['a'] }], markers: [{ nodeId: 'a', roomId: 'r', x: 1, y: 2, heading: null }] }],
      nodes: { a: { floorKey: 'pb', roomId: 'r', roomName: 'R', index: 0, count: 1, label: null } },
    };
    const out = prefixMiniMap(model, 'comunes');
    expect(out.floors[0].rooms[0].nodeIds).toEqual(['comunes::a']);
    expect(out.floors[0].markers[0].nodeId).toBe('comunes::a');
    expect(Object.keys(out.nodes)).toEqual(['comunes::a']);
    expect(model.nodes.a).toBeTruthy();
  });
});

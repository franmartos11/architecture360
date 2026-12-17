import { describe, it, expect } from 'vitest';
import { resolveSiteDisplay, combinedPlanStatus, unitsPageHref, unitTourHref, type SiteDisplaySource } from './site-display';
import type { ProjectTourSource } from './project-tour';

const plan = (ids: string[]) => ({
  imageUrl: 'https://x/plano.jpg',
  units: Object.fromEntries(ids.map(id => [id, { x: 10, y: 20 }])),
});

function project(over: Partial<SiteDisplaySource> = {}): SiteDisplaySource {
  return {
    projectType: 'duplex',
    saleMode: 'venta',
    siteDisplay: null,
    units: [{ dbId: 'u1', id: 'A' }, { dbId: 'u2', id: 'A' }],
    buildings: [
      { id: 'b1', floors: [{ planImage: undefined }] },
      { id: 'b2', floors: [{ planImage: undefined }] },
    ],
    ...over,
  } as unknown as SiteDisplaySource;
}

const conPlano = [
  { id: 'b1', floors: [{ planImage: undefined }] },
  { id: 'b2', floors: [{ planImage: 'https://x/b2.jpg' }] },
];

describe('resolveSiteDisplay', () => {
  it('projectTour por defecto: false en duplex, true en edificio; el valor guardado gana', () => {
    expect(resolveSiteDisplay(project()).projectTour).toBe(false);
    expect(resolveSiteDisplay(project({ projectType: 'edificio' })).projectTour).toBe(true);
    expect(resolveSiteDisplay(project({ siteDisplay: { projectTour: true } })).projectTour).toBe(true);
    expect(resolveSiteDisplay(project({ projectType: 'edificio', siteDisplay: { projectTour: false } })).projectTour).toBe(false);
  });

  it('tourTransitions: prendido por defecto; el valor guardado gana', () => {
    expect(resolveSiteDisplay(project()).tourTransitions).toBe(true);
    expect(resolveSiteDisplay(project({ siteDisplay: { tourTransitions: false } })).tourTransitions).toBe(false);
    expect(resolveSiteDisplay(project({ siteDisplay: { tourTransitions: true } })).tourTransitions).toBe(true);
  });

  it('combinedPlan: null con per-building, sin imagen, con unidad sin ubicar o con un solo edificio; el plan si todas tienen entrada (aunque sobre una clave borrada)', () => {
    const combined = (over: Partial<SiteDisplaySource> = {}, cp = plan(['u1', 'u2'])) =>
      resolveSiteDisplay(project({ siteDisplay: { unitsPlan: 'combined', combinedPlan: cp }, ...over })).combinedPlan;
    expect(resolveSiteDisplay(project({ siteDisplay: { unitsPlan: 'per-building', combinedPlan: plan(['u1', 'u2']) } })).combinedPlan).toBeNull();
    expect(combined({}, { ...plan(['u1', 'u2']), imageUrl: '' })).toBeNull();
    expect(combined({}, plan(['u1']))).toBeNull();
    expect(combined({ buildings: [project().buildings[0]] })).toBeNull();
    expect(combined()).toEqual(plan(['u1', 'u2']));
    expect(combined({}, plan(['u1', 'u2', 'borrada']))).toEqual(plan(['u1', 'u2', 'borrada']));
  });

  it('unitsList: false solo si está apagado y hay plano; sin ningún planImage sigue true', () => {
    expect(resolveSiteDisplay(project()).unitsList).toBe(true);
    expect(resolveSiteDisplay(project({ siteDisplay: { unitsList: false } })).unitsList).toBe(true);
    expect(resolveSiteDisplay(project({ siteDisplay: { unitsList: false }, buildings: conPlano as never })).unitsList).toBe(false);
    expect(resolveSiteDisplay(project({ siteDisplay: { unitsList: true }, buildings: conPlano as never })).unitsList).toBe(true);
  });

  it('plansBuildingId: buildings[0] con plano conjunto; primer edificio con planImage si no; null en casa', () => {
    const conjunto = project({ siteDisplay: { unitsPlan: 'combined', combinedPlan: plan(['u1', 'u2']) }, buildings: conPlano as never });
    expect(resolveSiteDisplay(conjunto).plansBuildingId).toBe('b1');
    expect(resolveSiteDisplay(project({ buildings: conPlano as never })).plansBuildingId).toBe('b2');
    expect(resolveSiteDisplay(project()).plansBuildingId).toBeNull();
    expect(resolveSiteDisplay(project({ projectType: 'casa', buildings: conPlano as never })).plansBuildingId).toBeNull();
  });
});

describe('combinedPlanStatus', () => {
  it('unplaced lista las unidades sin entrada; offered false en edificio (hasFloorStep)', () => {
    const p = project({ siteDisplay: { combinedPlan: plan(['u1']) } });
    const s = combinedPlanStatus(p);
    expect(s.offered).toBe(true);
    expect(s.missingImage).toBe(false);
    expect(s.unplaced.map(u => u.dbId)).toEqual(['u2']);
    expect(combinedPlanStatus(project({ projectType: 'edificio' })).offered).toBe(false);
    expect(combinedPlanStatus(project()).missingImage).toBe(true);
  });
});

describe('unitsPageHref', () => {
  it('/unidades o /edificio/<plansBuildingId>', () => {
    expect(unitsPageHref(project(), '/proyecto/x')).toBe('/proyecto/x/unidades');
    expect(unitsPageHref(project({ siteDisplay: { unitsList: false }, buildings: conPlano as never }), '/proyecto/x')).toBe('/proyecto/x/edificio/b2');
  });
});

describe('unitTourHref', () => {
  const tour = { initialNodeId: 'a', nodes: [{ id: 'a', name: 'A', imageUrl: 'a.jpg' }] };
  const unit = (dbId: string, buildingId: string, modelName: string, tourData: unknown = tour) =>
    ({ id: 'A', dbId, buildingId, modelName, floor: 1, totalArea: 80, status: 'available', tourData });
  const withTours = (units: unknown[], over: Record<string, unknown> = {}) =>
    ({ ...project(), units, commonAreasTour: null, projectTourSettings: null, ...over }) as unknown as SiteDisplaySource & ProjectTourSource;

  it('una sola tipología (juntando los dos edificios): ficha de la representativa en ?tab=tour360', () => {
    const p = withTours([unit('u1', 'b1', 'Modelo único'), unit('u2', 'b1', 'modelo único '), unit('u3', 'b2', 'Modelo único'), unit('u4', 'b2', 'Modelo único')]);
    const href = unitTourHref(p, '/proyecto/x');
    expect(href).toMatch(/^\/proyecto\/x\/edificio\/b[12]\/unidad\/.+\?tab=tour360$/);
    expect(href).toContain('/unidad/u');
  });

  it('con dos modelos distintos devuelve unitsPageHref', () => {
    const p = withTours([unit('u1', 'b1', 'Modelo A'), unit('u2', 'b2', 'Modelo B')]);
    expect(unitTourHref(p, '/proyecto/x')).toBe(unitsPageHref(p, '/proyecto/x'));
  });

  it('sin tourData devuelve null', () => {
    const p = withTours([unit('u1', 'b1', 'Modelo A', null), unit('u2', 'b2', 'Modelo A', null)]);
    expect(unitTourHref(p, '/proyecto/x')).toBeNull();
  });
});

describe('plano conjunto en proyectos de una casa', () => {
  it('no se ofrece (sin paso de unidades)', () => {
    const casa = project({ projectType: 'casa', siteDisplay: { unitsPlan: 'combined', combinedPlan: plan(['u1', 'u2']) } });
    expect(combinedPlanStatus(casa).offered).toBe(false);
    expect(resolveSiteDisplay(casa).combinedPlan).toBeNull();
  });
});

describe('unitTourHref con código raro', () => {
  it('escapa el segmento de la unidad', () => {
    const src = {
      ...project({ units: [{ dbId: 'u1', id: 'A/1 #2', buildingId: 'b1', modelName: 'M', floor: 1, totalArea: 80, status: 'available', tourData: { initialNodeId: 'a', nodes: [{ id: 'a', name: 'A', imageUrl: 'a.jpg' }] } }] as never }),
      commonAreasTour: null, projectTourSettings: null, amenities: [],
    } as unknown as SiteDisplaySource & ProjectTourSource;
    expect(unitTourHref(src, '/p')).toBe('/p/edificio/b1/unidad/A%2F1%20%232?tab=tour360');
  });
});

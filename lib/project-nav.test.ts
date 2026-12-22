import { describe, it, expect } from 'vitest';
import { projectNavHrefs, projectSectionFor, type ProjectNavInfo } from './project-nav';

describe('projectNavHrefs', () => {
  it('casa: el link de unidades va directo a la casa', () => {
    expect(projectNavHrefs('', { buildingId: 'b', unitId: 'u', label: 'Casa' }).units).toBe('/edificio/b/unidad/u');
  });

  it('units va a /edificio/<id> con unitsList false; a /unidades por defecto; singleUnit gana siempre', () => {
    expect(projectNavHrefs('/p', undefined, 'b1', false).units).toBe('/p/edificio/b1');
    expect(projectNavHrefs('/p', undefined, 'b1').units).toBe('/p/unidades');
    expect(projectNavHrefs('/p', undefined, 'b1', true).units).toBe('/p/unidades');
    // Sin plano al que llevar, sigue yendo al listado.
    expect(projectNavHrefs('/p', undefined, undefined, false).units).toBe('/p/unidades');
    expect(projectNavHrefs('/p', { buildingId: 'b', unitId: 'u', label: 'Casa' }, 'b1', false).units).toBe('/p/edificio/b/unidad/u');
  });

  it('en subdominio el inicio es "/" y el resto no duplica la barra', () => {
    const h = projectNavHrefs('');
    expect(h.home).toBe('/');
    expect(h.masterplan).toBe('/masterplan');
  });

  it('avance de obra apunta a la sección de la landing, también desde una sub-ruta', () => {
    expect(projectNavHrefs('').progress).toBe('/#avance');
    expect(projectNavHrefs('/proyecto/torre').progress).toBe('/proyecto/torre#avance');
  });
});

describe('projectSectionFor con el listado apagado', () => {
  const info = { unitsLabel: 'Unidades', unitsAvailable: 4, unitsList: false, amenitiesCount: 0, buildingNames: { b1: 'Dúplex' },
    explore: { hasFacade: false, plans: { buildingId: 'b1', label: 'Plano de unidades' } },
  } as unknown as ProjectNavInfo;

  it('el plano de unidades sigue siendo Explorar 360 (Unidades no está en la barra)', () => {
    const s = projectSectionFor('/p/edificio/b1', '/p', info);
    expect(s?.group).toBe('Explorar 360');
    expect(s?.label).toBe('Plano de unidades');
  });
});

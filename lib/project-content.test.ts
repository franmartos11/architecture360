import { describe, it, expect } from 'vitest';
import { projectHasContent } from './project-content';

type Source = Parameters<typeof projectHasContent>[0];

function project(over: Partial<Source> = {}): Source {
  return {
    amenities: [],
    pointsOfInterest: [],
    units: [],
    aerialSlides: [],
    buildings: [],
    projectType: 'edificio',
    saleMode: 'venta',
    projectTourSettings: null,
    ...over,
  } as Source;
}

describe('projectHasContent', () => {
  it('proyecto vacío: nada tiene contenido', () => {
    expect(projectHasContent(project())).toEqual({
      amenities: false, location: false, units: false, facade: false, tour: false,
    });
  });

  it('amenities: alcanza una, aunque no tenga foto', () => {
    expect(projectHasContent(project({ amenities: [{ images: [] }] as unknown as Source['amenities'] })).amenities).toBe(true);
  });

  it('ubicación: con coordenadas o con puntos de interés; una sola coordenada no alcanza', () => {
    expect(projectHasContent(project({ latitude: -24.7, longitude: -65.4 })).location).toBe(true);
    expect(projectHasContent(project({ pointsOfInterest: [{}] as unknown as Source['pointsOfInterest'] })).location).toBe(true);
    expect(projectHasContent(project({ latitude: -24.7 })).location).toBe(false);
  });

  it('ubicación: latitud 0 cuenta como coordenada', () => {
    expect(projectHasContent(project({ latitude: 0, longitude: 0 })).location).toBe(true);
  });

  it('fachada: solo con vista aérea; la imagen principal (portada) sola no alcanza', () => {
    expect(projectHasContent(project({ aerialSlides: [{}] as unknown as Source['aerialSlides'] })).facade).toBe(true);
    expect(projectHasContent({ ...project(), masterplanImage: 'https://x/m.jpg' } as Source).facade).toBe(false);
  });

  it('unidades y recorrido (un recorrido sin escenas no cuenta: el link llevaría a una pantalla vacía)', () => {
    const p = projectHasContent(project({
      units: [{}] as unknown as Source['units'],
      commonAreasTour: { nodes: [] } as unknown as Source['commonAreasTour'],
    }));
    expect(p.units).toBe(true);
    expect(p.tour).toBe(false);
    const conEscena = projectHasContent(project({
      commonAreasTour: { initialNodeId: 'a', nodes: [{ id: 'a', name: 'A', imageUrl: 'a.jpg' }] },
    }));
    expect(conEscena.tour).toBe(true);
  });

  describe('recorrido 360° (capítulos del recorrido completo)', () => {
    const tour = { initialNodeId: 'a', nodes: [{ id: 'a', name: 'A', imageUrl: 'a.jpg' }] };
    const unitWithTour = { id: '1A', dbId: 'u1', modelName: 'Studio', buildingId: 'b1', floor: 1, totalArea: 40, status: 'available', tourData: tour };

    it('tour is true with only a unit tour (no common areas)', () => {
      expect(projectHasContent(project({ units: [unitWithTour] as unknown as Source['units'] })).tour).toBe(true);
    });

    it('tour is false when every chapter is hidden', () => {
      const p = project({
        commonAreasTour: tour,
        units: [unitWithTour] as unknown as Source['units'],
        projectTourSettings: { hidden: ['espacios-comunes', 'studio'] },
      });
      expect(projectHasContent(p).tour).toBe(false);
    });

    it('tour is false for land projects with only unit tours', () => {
      expect(projectHasContent(project({ projectType: 'loteo', units: [unitWithTour] as unknown as Source['units'] })).tour).toBe(false);
    });

    it('tour: false en duplex sin site_display aunque haya capítulos; true si siteDisplay.projectTour es true', () => {
      const duplex = { projectType: 'duplex' as const, commonAreasTour: tour, units: [unitWithTour] as unknown as Source['units'] };
      expect(projectHasContent(project(duplex)).tour).toBe(false);
      expect(projectHasContent(project({ ...duplex, siteDisplay: { projectTour: true } })).tour).toBe(true);
    });

    it('common areas alone still count', () => {
      expect(projectHasContent(project({ commonAreasTour: tour })).tour).toBe(true);
    });
  });
});

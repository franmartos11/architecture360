import { describe, it, expect } from 'vitest';
import { localizarProyecto, localizarPlanes } from './localizar';
import { huella } from './campos';
import { proyectoDePrueba } from '@/lib/test-helpers/proyecto-traducible';
import type { TraduccionGuardada } from '@/types';
import type { FinancingPlan } from '@/lib/financing';

const tr = (clave: string, fuente: string, texto: string, locale: 'en' = 'en'): TraduccionGuardada =>
  ({ locale, clave, fuente_hash: huella(fuente), texto });

describe('localizarProyecto', () => {
  it('en castellano devuelve el mismo proyecto, sin traducciones', () => {
    const p = proyectoDePrueba({ traducciones: [tr('proyecto:description', 'Un edificio frente al parque.', 'A building facing the park.')] });
    const r = localizarProyecto(p, 'es');
    expect(r.pendientes).toBe(0);
    expect(r.project.description).toBe('Un edificio frente al parque.');
    expect(r.project.traducciones).toBeUndefined();
  });

  it('en inglés reemplaza los campos con huella vigente', () => {
    const p = proyectoDePrueba({ traducciones: [
      tr('proyecto:description', 'Un edificio frente al parque.', 'A building facing the park.'),
      tr('amenity:a1:name', 'Pileta climatizada', 'Heated pool'),
    ] });
    const { project } = localizarProyecto(p, 'en');
    expect(project.description).toBe('A building facing the park.');
    expect(project.amenities[0].name).toBe('Heated pool');
    expect(project.traducciones).toBeUndefined();
  });

  it('si el castellano cambió, queda el castellano y cuenta como pendiente', () => {
    const p = proyectoDePrueba({ description: 'nuevo', traducciones: [tr('proyecto:description', 'viejo', 'old')] });
    const r = localizarProyecto(p, 'en');
    expect(r.project.description).toBe('nuevo');
    expect(r.pendientes).toBeGreaterThanOrEqual(1);
  });

  it('cuenta como pendiente un campo sin traducción', () => {
    const p = proyectoDePrueba({
      description: 'Uno', tagline: 'Dos', beforeAfter: [], themeConfig: undefined, commonAreasTour: undefined,
      constructionProgress: undefined, buildings: [], units: [], aerialSlides: [], amenities: [{ id: 'a', name: 'Tres', images: [] }],
      pointsOfInterest: [], bimModels: [], collaborators: [],
      traducciones: [tr('proyecto:description', 'Uno', 'One')],
    });
    expect(localizarProyecto(p, 'en').pendientes).toBe(2);
  });

  it('ignora traducciones de otro idioma o de claves que ya no existen', () => {
    const p = proyectoDePrueba({ traducciones: [
      { ...tr('proyecto:description', 'Un edificio frente al parque.', 'Otro'), locale: 'pt' as never },
      tr('amenity:zzz:name', 'Nada', 'Nothing'),
    ] });
    const { project } = localizarProyecto(p, 'en');
    expect(project.description).toBe('Un edificio frente al parque.');
  });

  it('la etiqueta de piso traducida llega a las cocheras', () => {
    const p = proyectoDePrueba({ traducciones: [tr('piso:f2:label', 'Cocheras del fondo', 'Basement level')] });
    const { project } = localizarProyecto(p, 'en');
    expect(project.buildings[0].floors[1].label).toBe('Basement level');
    expect(project.units[0].parkingSpots?.[0].floorLabel).toBe('Basement level');
  });

  it('no modifica el proyecto de entrada', () => {
    const p = proyectoDePrueba({ traducciones: [tr('amenity:a1:name', 'Pileta climatizada', 'Heated pool')] });
    localizarProyecto(p, 'en');
    expect(p.amenities[0].name).toBe('Pileta climatizada');
    expect(p.traducciones).toHaveLength(1);
  });
});

describe('localizarPlanes', () => {
  const planes = [{ id: 'p1', name: 'Pozo 36 cuotas', note: 'Ajusta por CAC' } as FinancingPlan];

  it('traduce nombre y nota con huella vigente; sin traducción queda igual', () => {
    const r = localizarPlanes(planes, [tr('plan:p1:name', 'Pozo 36 cuotas', 'Off-plan, 36 installments')], 'en');
    expect(r[0].name).toBe('Off-plan, 36 installments');
    expect(r[0].note).toBe('Ajusta por CAC');
    expect(planes[0].name).toBe('Pozo 36 cuotas');
  });

  it('en castellano devuelve el mismo array', () => {
    expect(localizarPlanes(planes, [tr('plan:p1:name', 'Pozo 36 cuotas', 'X')], 'es')).toBe(planes);
  });
});

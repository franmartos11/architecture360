import { describe, it, expect } from 'vitest';
import { buildCombinedPlanView, COMBINED_FLOOR_ID, firstUnitOfBuilding, seedCombinedPlan } from './combined-plan';
import type { CombinedPlan, Unit } from '@/types';

const square = (o: number) => [{ x: o, y: o }, { x: o + 10, y: o }, { x: o + 10, y: o + 10 }, { x: o, y: o + 10 }];

const unit = (dbId: string, id: string, buildingId: string, polygon?: Unit['polygon']) =>
  ({ id, dbId, name: id, buildingId, floorId: `${buildingId}-f1`, polygon }) as Unit;

describe('buildCombinedPlanView', () => {
  it('pastillas con unitId = dbId y polígono del plan', () => {
    const units = [unit('u1', 'A1', 'd1', square(0)), unit('u2', 'A2', 'd1')];
    const plan: CombinedPlan = {
      imageUrl: 'https://img/conjunto.webp',
      units: { u1: { x: 12, y: 34, polygon: square(50) }, u2: { x: 56, y: 78 } },
    };
    const { floor, units: out } = buildCombinedPlanView(units, plan);

    expect(floor).toEqual({
      id: COMBINED_FLOOR_ID,
      number: 1,
      label: '',
      planImage: 'https://img/conjunto.webp',
      unitDots: [{ unitId: 'u1', x: 12, y: 34 }, { unitId: 'u2', x: 56, y: 78 }],
    });
    expect(out[0].polygon).toEqual(square(50));
    // Sin polígono en el plan, la unidad queda sin forma (no se usa la del plano por dúplex).
    expect(out[1].polygon).toBeUndefined();
  });

  it('dos unidades "Modelo A" de distintos edificios quedan las dos, con su buildingId', () => {
    const units = [unit('u1', 'Modelo A', 'd1'), unit('u2', 'Modelo A', 'd2')];
    const plan: CombinedPlan = {
      imageUrl: 'x',
      units: { u1: { x: 1, y: 1, polygon: square(0) }, u2: { x: 2, y: 2, polygon: square(20) } },
    };
    const { floor, units: out } = buildCombinedPlanView(units, plan);

    expect(out.map(u => [u.dbId, u.id, u.buildingId, u.floorId])).toEqual([
      ['u1', 'Modelo A', 'd1', 'd1-f1'],
      ['u2', 'Modelo A', 'd2', 'd2-f1'],
    ]);
    expect(out[1].polygon).toEqual(square(20));
    expect(floor.unitDots.map(d => d.unitId)).toEqual(['u1', 'u2']);
  });

  it('no muta las unidades de entrada', () => {
    const original = square(0);
    const units = [unit('u1', 'A1', 'd1', original)];
    const snapshot = structuredClone(units);
    const plan: CombinedPlan = { imageUrl: 'x', units: { u1: { x: 5, y: 5, polygon: square(40) } } };

    const { units: out } = buildCombinedPlanView(units, plan);

    expect(units).toEqual(snapshot);
    expect(out[0]).not.toBe(units[0]);
  });
});

describe('firstUnitOfBuilding', () => {
  const units = [unit('u1', 'Modelo A', 'd1'), unit('u2', 'Modelo A', 'd2'), unit('u3', 'Modelo B', 'd2')];

  it('la primera unidad (en orden) del edificio de la URL', () => {
    expect(firstUnitOfBuilding(units, 'd2')?.dbId).toBe('u2');
  });

  it('si el edificio no tiene unidades, la primera de todas; sin unidades, null', () => {
    expect(firstUnitOfBuilding(units, 'd9')?.dbId).toBe('u1');
    expect(firstUnitOfBuilding([], 'd1')).toBeNull();
  });
});

describe('seedCombinedPlan', () => {
  const plan: CombinedPlan = { imageUrl: 'https://a.com/p.jpg', units: {} };

  it('suma solo las que faltan', () => {
    const base: CombinedPlan = { ...plan, units: { u1: { x: 5, y: 5 } } };
    const out = seedCombinedPlan(base, [
      { dbId: 'u1', polygon: square(0), dot: { x: 1, y: 1 } },
      { dbId: 'u2', polygon: square(20), dot: { x: 25, y: 25 } },
    ]);
    expect(Object.keys(out.units).sort()).toEqual(['u1', 'u2']);
    expect(out.units.u2).toEqual({ polygon: square(20), x: 25, y: 25 });
  });

  it('no pisa una ya ubicada', () => {
    const base: CombinedPlan = { ...plan, units: { u1: { x: 5, y: 5 } } };
    const out = seedCombinedPlan(base, [{ dbId: 'u1', polygon: square(0), dot: { x: 1, y: 1 } }]);
    expect(out.units.u1).toEqual({ x: 5, y: 5 });
  });

  it('sin pastilla usa el centroide', () => {
    const out = seedCombinedPlan(plan, [{ dbId: 'u1', polygon: square(0) }]);
    expect(out.units.u1).toEqual({ polygon: square(0), x: 5, y: 5 });
  });

  it('saltea las que no tienen forma ni pastilla', () => {
    const out = seedCombinedPlan(plan, [{ dbId: 'u1' }, { dbId: 'u2', polygon: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }]);
    expect(out.units).toEqual({});
  });
});

describe('seedCombinedPlan con valores fuera de rango', () => {
  const base: CombinedPlan = { imageUrl: 'https://img/c.webp', units: {} };

  it('lleva forma, x e y a 0..100', () => {
    const out = seedCombinedPlan(base, [{
      dbId: 'u1',
      polygon: [{ x: -5, y: 10 }, { x: 120, y: 10 }, { x: 50, y: 130 }],
      dot: { x: 101, y: -3 },
    }]);
    expect(out.units.u1.polygon).toEqual([{ x: 0, y: 10 }, { x: 100, y: 10 }, { x: 50, y: 100 }]);
    expect(out.units.u1).toMatchObject({ x: 100, y: 0 });
  });

  it('una forma de más de 200 puntos se saltea (no se recorta) y queda el centroide', () => {
    const big = Array.from({ length: 201 }, (_, i) => ({ x: i % 2 ? 10 : 30, y: i % 2 ? 10 : 30 }));
    const out = seedCombinedPlan(base, [{ dbId: 'u1', polygon: big }]);
    expect(out.units.u1.polygon).toBeUndefined();
    expect(out.units.u1.x).toBeGreaterThan(0);
    expect(out.units.u1.x).toBeLessThanOrEqual(100);
  });
});

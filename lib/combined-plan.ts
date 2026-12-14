import type { CombinedPlan, Floor, Unit, UnitDot } from '@/types';

/** id del piso virtual del plano conjunto (no existe en la base). */
export const COMBINED_FLOOR_ID = 'conjunto';

/**
 * Piso virtual (id COMBINED_FLOOR_ID, number 1, label '', planImage = plan.imageUrl, unitDots { unitId: dbId, x, y })
 * y las unidades con `polygon` reemplazado por el del plan. buildingId y el resto de la unidad no cambian.
 * Las pastillas van por dbId porque el código se repite entre dúplex ("Modelo A" en cada uno).
 */
export function buildCombinedPlanView(units: Unit[], plan: CombinedPlan): { floor: Floor; units: Unit[] } {
  const unitDots: UnitDot[] = [];
  const out = units.map(u => {
    const placed = plan.units[u.dbId];
    if (placed) unitDots.push({ unitId: u.dbId, x: placed.x, y: placed.y });
    // La forma por dúplex no vale sobre esta imagen: sin forma en el plan, queda sin forma.
    return { ...u, polygon: placed?.polygon };
  });
  return {
    floor: { id: COMBINED_FLOOR_ID, number: 1, label: '', planImage: plan.imageUrl, unitDots },
    units: out,
  };
}

/** Unidad elegida al entrar al plano conjunto: la primera del edificio de la URL; si no tiene, la primera de todas. */
export function firstUnitOfBuilding(units: Unit[], buildingId: string): Unit | null {
  return units.find(u => u.buildingId === buildingId) ?? units[0] ?? null;
}

type SeedSource = { dbId: string; polygon?: { x: number; y: number }[]; dot?: { x: number; y: number } };

const clamp100 = (n: number) => Math.min(100, Math.max(0, n));
/** Tope de puntos por forma que acepta el guardado (PATCH /api/admin/project). */
const MAX_POLYGON_POINTS = 200;

/** Suma al plan las unidades que todavía no tiene, con su forma y su pastilla de origen. Nunca pisa una ya ubicada.
 *  Sin pastilla de origen: x/y = centroide del polígono. Sin polígono ni pastilla: se saltea.
 *  Todo se lleva a 0..100 (lo que valida el guardado); una forma de más de 200 puntos se saltea
 *  (no se recorta: quedaría deforme) y la unidad conserva solo su pastilla. */
export function seedCombinedPlan(plan: CombinedPlan, from: SeedSource[]): CombinedPlan {
  const units = { ...plan.units };
  for (const s of from) {
    if (units[s.dbId]) continue;
    const raw = s.polygon && s.polygon.length >= 3 ? s.polygon : undefined;
    const polygon = raw && raw.length <= MAX_POLYGON_POINTS
      ? raw.map(p => ({ x: clamp100(p.x), y: clamp100(p.y) }))
      : undefined;
    const pos = s.dot ?? (raw ? {
      x: raw.reduce((a, p) => a + p.x, 0) / raw.length,
      y: raw.reduce((a, p) => a + p.y, 0) / raw.length,
    } : null);
    if (!pos) continue;
    const x = clamp100(pos.x);
    const y = clamp100(pos.y);
    units[s.dbId] = polygon ? { polygon, x, y } : { x, y };
  }
  return { ...plan, units };
}

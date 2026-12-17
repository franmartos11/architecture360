import { describe, it, expect } from 'vitest';
import { planFlight, trapezoid, type FlightLeg } from './flight';
import { normalizeYaw } from './transition-math';

const DEG = Math.PI / 180;
const REST = { yaw: 0, pitch: 0, fov: Math.PI / 2 };
const leg = (viaYaw: number | null, enterYaw = 0): FlightLeg => ({
  via: viaYaw == null ? null : { yaw: viaYaw, pitch: 0 },
  enter: { yaw: enterYaw, pitch: 0, fov: Math.PI / 2 },
});

/** Muestrea el vuelo a 60 fps. */
function sample(flight: ReturnType<typeof planFlight>) {
  const out = [];
  for (let t = 0; t <= flight.durationMs + 1; t += 1000 / 60) out.push({ t, ...flight.at(t) });
  return out;
}

describe('trapezoid', () => {
  it('va de 0 a 1 sin retroceder, con arranque y frenada suaves', () => {
    for (const a of [0.2, 0.35, 0.5]) {
      expect(trapezoid(0, a)).toBe(0);
      expect(trapezoid(1, a)).toBeCloseTo(1);
      let prev = 0;
      for (let t = 0.01; t <= 1; t += 0.01) { expect(trapezoid(t, a)).toBeGreaterThanOrEqual(prev); prev = trapezoid(t, a); }
      // Arranque suave: casi nada en el primer 1 %.
      expect(trapezoid(0.01, a)).toBeLessThan(0.001);
      expect(trapezoid(0.5, a)).toBeCloseTo(0.5);
    }
  });
});

describe('planFlight', () => {
  it('flecha de frente: un segundo, sin giro', () => {
    const f = planFlight(REST, [leg(0)]);
    expect(f.durationMs).toBe(1000);
    for (const s of sample(f)) expect(s.from.yaw).toBeCloseTo(0);
  });

  it('giro de 180°: pico de velocidad acotado (~250°/s), nada de latigazo', () => {
    const f = planFlight(REST, [leg(Math.PI)]);
    const s = sample(f);
    let peak = 0;
    for (let i = 1; i < s.length; i++) peak = Math.max(peak, Math.abs(normalizeYaw(s[i].from.yaw - s[i - 1].from.yaw)) / (1 / 60));
    expect(peak / DEG).toBeLessThan(260);
    expect(f.durationMs).toBeLessThan(1600);
  });

  it('se ve hacia dónde se va antes de pasar: el corte empieza con el giro ya en ≥ 75 %', () => {
    for (const a of [45, 90, 135, 180]) {
      const f = planFlight(REST, [leg(a * DEG)]);
      const yawAtCut = f.at(f.cutStartMs(0)).from.yaw;
      expect(yawAtCut / (a * DEG)).toBeGreaterThanOrEqual(0.75);
    }
  });

  it('una sola cámara: la escena que entra gira junto con la que se va', () => {
    const f = planFlight(REST, [leg(Math.PI / 2, 0.3)]);
    for (const s of sample(f)) expect(normalizeYaw(s.to.yaw - s.from.yaw)).toBeCloseTo(normalizeYaw(0.3 - Math.PI / 2));
    expect(f.at(f.durationMs).to.yaw).toBeCloseTo(0.3);
  });

  it('todo hacia adelante: las dos escenas solo se acercan, a la misma velocidad, y la nueva aterriza en su fov de reposo', () => {
    const f = planFlight(REST, [leg(0)]);
    const s = sample(f);
    for (let i = 1; i < s.length; i++) {
      expect(s[i].from.fov).toBeLessThanOrEqual(s[i - 1].from.fov + 1e-12);
      expect(s[i].to.fov).toBeLessThanOrEqual(s[i - 1].to.fov + 1e-12);
      const rateFrom = Math.log(s[i].from.fov / s[i - 1].from.fov);
      const rateTo = Math.log(s[i].to.fov / s[i - 1].to.fov);
      expect(rateTo).toBeCloseTo(rateFrom, 9);
    }
    expect(f.at(f.durationMs).to.fov).toBeCloseTo(Math.PI / 2);
    expect(f.at(f.durationMs).done).toBe(true);
  });

  it('el corte es corto y cae en el pico de velocidad', () => {
    const f = planFlight(REST, [leg(0)]);
    const s = sample(f);
    const ghost = s.filter(x => x.mix > 0.15 && x.mix < 0.85);
    expect(ghost.length * (1000 / 60)).toBeLessThan(230);
    const mid = s.find(x => x.mix >= 0.5)!;
    // Velocidad de avance (log-fov) en el medio del corte ≈ la máxima.
    const rates = s.slice(1).map((x, i) => ({ t: x.t, r: -Math.log(x.from.fov / s[i].from.fov) }));
    const peak = Math.max(...rates.map(r => r.r));
    const atMid = rates.find(r => r.t >= mid.t)!.r;
    expect(atMid).toBeGreaterThan(0.95 * peak);
    expect(f.cutStartMs(0)).toBeLessThan(mid.t);
  });

  it('caminata de 3 tramos: tres cortes y nunca frena entre pasos', () => {
    const f = planFlight(REST, [leg(0, 0), leg(0, 0), leg(0, 0)]);
    const s = sample(f);
    expect(new Set(s.filter(x => x.mix >= 0.5 && x.mix < 1).map(x => x.leg))).toEqual(new Set([0, 1, 2]));
    // Velocidad de avance total (en tramos/s) en el medio: sin baches.
    const d = s.map(x => x.leg + x.u);
    const v = d.slice(1).map((x, i) => (x - d[i]) * 60);
    const peak = Math.max(...v);
    const middle = v.slice(Math.floor(v.length * 0.3), Math.floor(v.length * 0.7));
    for (const x of middle) expect(x).toBeGreaterThan(0.85 * peak);
    expect(f.durationMs).toBeLessThan(2500);
  });

  it('arranca desde el zoom que tenía el visitante', () => {
    const f = planFlight({ yaw: 0, pitch: 0, fov: 1 }, [leg(0)]);
    expect(f.at(0).from.fov).toBeCloseTo(1);
  });

  it('no mira el piso: el pitch va solo un poco hacia la flecha', () => {
    const f = planFlight(REST, [{ via: { yaw: 0, pitch: 0.6 }, enter: REST }]);
    expect(f.at(f.durationMs).from.pitch).toBeLessThan(0.25);
    expect(f.at(f.durationMs).to.pitch).toBeCloseTo(0);
  });
});

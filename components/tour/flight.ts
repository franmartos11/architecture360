import { FLY_PITCH_FACTOR, TURN_MIN_RAD, normalizeYaw, smoothstep, type ViewParams } from './transition-math';

// Un paso entre vistas 360° como un solo movimiento de cámara (lógica pura:
// dado el tiempo, cómo está cada escena). Lo que lo hace sentir "de cine":
//   - un único reloj: el giro y el avance arrancan y frenan juntos, con
//     curvas de velocidad trapezoidales (aceleran suave, crucero, frenan
//     suave), sin pasos encadenados;
//   - una sola cámara: la escena que entra gira junto con la que se va;
//   - todo hacia adelante: las dos escenas se acercan a la misma velocidad
//     (en escala logarítmica de fov) y la nueva aterriza en su fov de reposo;
//   - el corte entre escenas es corto y cae en el pico de velocidad, donde
//     el movimiento lo disimula;
//   - en una caminata la velocidad de crucero se mantiene entre pasos.

/** Cuánto se acerca cada paso (fov ×1/ZOOM de punta a punta). */
export const STEP_ZOOM = 1.5;
/** Avance de un paso / de cada paso extra de una caminata. */
export const STEP_MS = 1000;
export const WALK_STEP_MS = 650;
/** Giro: base + proporcional al ángulo (180° = 1,1 s, pico ~250°/s). */
export const TURN_BASE_MS = 350;
export const TURN_PER_PI_MS = 750;
/** El avance arranca cuando el giro va por acá (así el corte llega con el giro casi terminado: se ve hacia dónde se va). */
export const MOVE_AFTER_TURN = 0.45;
/** Mitad del ancho del corte, en avance del tramo (0..1), centrado en 0,5. */
export const CUT_HALF_WIDTH = 0.25;

const TURN_RAMP = 0.35;
const LZ = Math.log(STEP_ZOOM);

/**
 * Curva de avance con velocidad trapezoidal: rampa de aceleración suave
 * (coseno) durante la fracción `a`, crucero, y frenada simétrica.
 */
export function trapezoid(t: number, a: number): number {
  const x = Math.min(1, Math.max(0, t));
  const vmax = 1 / (1 - a);
  const ramp = (s: number) => vmax * a * (s / 2 - Math.sin(Math.PI * s) / (2 * Math.PI));
  if (x < a) return ramp(x / a);
  if (x > 1 - a) return 1 - ramp((1 - x) / a);
  return vmax * (a / 2 + (x - a));
}

export interface FlightLeg {
  /** Flecha hacia la que se avanza desde la escena que se deja (null: de frente). Solo cuenta la del primer tramo. */
  via: { yaw: number; pitch: number } | null;
  /** Vista en la que queda la escena que entra (hacia la flecha siguiente o la llegada). */
  enter: ViewParams;
}

export interface FlightFrame {
  /** Tramo en curso y avance dentro de él (0..1). */
  leg: number;
  u: number;
  /** Escena que se deja y escena que entra en este tramo. */
  from: ViewParams;
  to: ViewParams;
  /** Opacidad de la que entra. */
  mix: number;
  done: boolean;
}

export interface Flight {
  durationMs: number;
  at(ms: number): FlightFrame;
  /** Cuándo empieza y termina el corte del tramo `leg`. */
  cutStartMs(leg: number): number;
  cutEndMs(leg: number): number;
}

export function planFlight(start: ViewParams, legs: FlightLeg[]): Flight {
  const n = legs.length;
  const via = legs[0]?.via ?? null;
  const delta = via ? normalizeYaw(via.yaw - start.yaw) : 0;
  const pitchTarget = via ? via.pitch * FLY_PITCH_FACTOR : start.pitch;
  const turnMs = Math.abs(delta) < TURN_MIN_RAD ? 0 : TURN_BASE_MS + TURN_PER_PI_MS * (Math.abs(delta) / Math.PI);
  const moveAt = turnMs * MOVE_AFTER_TURN;
  const moveMs = STEP_MS + WALK_STEP_MS * (n - 1);
  const moveRamp = 0.4 / Math.sqrt(n);
  const durationMs = Math.round(moveAt + moveMs);

  const progress = (ms: number) => n * trapezoid((ms - moveAt) / moveMs, moveRamp);
  const timeAt = (d: number) => {
    let lo = moveAt, hi = moveAt + moveMs;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (progress(mid) < d) lo = mid; else hi = mid; }
    return hi;
  };

  const at = (ms: number): FlightFrame => {
    const t = Math.min(Math.max(ms, 0), durationMs);
    const rot = turnMs ? trapezoid(t / turnMs, TURN_RAMP) : 1;
    // Lo que falta girar: se aplica igual a las dos escenas (una sola cámara).
    const yawOffset = -(1 - rot) * delta;
    const pitchOffset = -(1 - rot) * (pitchTarget - start.pitch);
    const d = progress(t);
    const leg = Math.min(n - 1, Math.floor(d));
    const u = d - leg;
    const prev = leg === 0 ? null : legs[leg - 1].enter;
    const baseFov = prev ? prev.fov : start.fov;
    const fromYaw = prev ? prev.yaw : (via?.yaw ?? start.yaw);
    const fromPitch = prev ? prev.pitch : pitchTarget;
    const enter = legs[leg].enter;
    return {
      leg,
      u,
      from: { yaw: fromYaw + yawOffset, pitch: fromPitch + pitchOffset, fov: baseFov * Math.exp(-LZ * u) },
      to: { yaw: enter.yaw + yawOffset, pitch: enter.pitch + pitchOffset, fov: enter.fov * Math.exp(LZ * (1 - u)) },
      mix: smoothstep((u - (0.5 - CUT_HALF_WIDTH)) / (2 * CUT_HALF_WIDTH)),
      done: ms >= durationMs,
    };
  };

  return {
    durationMs,
    at,
    cutStartMs: leg => timeAt(leg + 0.5 - CUT_HALF_WIDTH),
    cutEndMs: leg => timeAt(leg + 0.5 + CUT_HALF_WIDTH),
  };
}

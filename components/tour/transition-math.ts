import type { TourLinkHotspot, TourNode } from '@/types';
import type { MiniMapModel } from '@/lib/tour-minimap';
import { splitSceneKey } from '@/lib/project-tour';

// Números y cuentas de las transiciones entre vistas 360° (ver el diseño
// docs/superpowers/specs/2026-12-15-transiciones-360-design.md). Lógica pura.

const DEG = Math.PI / 180;

// La coreografía del paso (giro, avance, corte, aterrizaje) está en flight.ts.
/** Giros menores a esto no se hacen: se avanza de frente. */
export const TURN_MIN_RAD = 8 * DEG;
/** Al avanzar no se mira el piso: el pitch va solo un poco hacia el de la flecha. */
export const FLY_PITCH_FACTOR = 0.3;
/** Campo visual máximo del visor (el limitador de Marzipano). */
export const MAX_FOV = 100 * DEG;
/** Durante el vuelo, la escena que entra puede venir más abierta que eso. */
export const WIDE_MAX_FOV = 140 * DEG;
/** Cambio de la liviana a la nítida. */
export const PREVIEW_SWAP_MS = 300;
/** Recién a partir de acá aparece «Cargando 360°». */
export const LOADING_HINT_MS = 2500;
/** Con movimiento reducido: solo el fundido de siempre. */
export const REDUCED_FADE_MS = 1000;
/** Desenfoque mientras se ve la liviana. */
export const PREVIEW_BLUR_PX = 6;
/** Completas vecinas que se precargan primero. */
export const NEIGHBOR_MAX = 3;

export type ViewParams = { yaw: number; pitch: number; fov: number };

/** Lleva un ángulo a (−π, π]. */
export function normalizeYaw(rad: number): number {
  const twoPi = 2 * Math.PI;
  const r = rad - twoPi * Math.floor((rad + Math.PI) / twoPi); // [−π, π)
  return r <= -Math.PI ? r + twoPi : r;
}

/** El equivalente de `to` más cercano a `from`: interpolar hacia él nunca da la vuelta larga. */
export function shortestYawTarget(from: number, to: number): number {
  return from + normalizeYaw(to - from);
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/**
 * En qué plano está la vista: capítulo + planta. Dos direcciones
 * calibradas solo se pueden comparar sobre el mismo plano (cada plano tiene
 * su propio «arriba»). null = el minimapa no sabe dónde está.
 */
export function planKeyFor(nodeId: string, miniMap: MiniMapModel | null | undefined): string | null {
  const info = miniMap?.nodes[nodeId];
  if (!info) return null;
  return `${splitSceneKey(nodeId)?.chapterId ?? ''}|${info.floorKey}`;
}

/**
 * Hacia dónde mirar al llegar: lo que cargó el admin en la flecha; si no,
 * seguir mirando hacia donde se iba (cuando las dos vistas tienen dirección
 * calibrada sobre el mismo plano); si no, de espaldas a la flecha de vuelta
 * del destino; si no, null = el initialView del destino.
 */
export function arrivalView(args: { hotspot: TourLinkHotspot | null; from: TourNode; to: TourNode; samePlan: boolean }): { yaw: number; pitch: number } | null {
  const { hotspot, from, to, samePlan } = args;
  if (!hotspot) return null;
  if (hotspot.targetYaw !== undefined || hotspot.targetPitch !== undefined) {
    return { yaw: hotspot.targetYaw ?? to.initialView?.yaw ?? 0, pitch: hotspot.targetPitch ?? 0 };
  }
  const hs = from.planPoint?.heading;
  const ht = to.planPoint?.heading;
  if (samePlan && typeof hs === 'number' && typeof ht === 'number') {
    const bearing = hs * DEG + hotspot.yaw;
    return { yaw: normalizeYaw(bearing - ht * DEG), pitch: 0 };
  }
  // Sin calibrar: si el destino tiene la flecha de vuelta, se llega de
  // espaldas a ella (mirando hacia donde se iba, no a una pared cualquiera).
  const back = to.linkHotspots?.find(h => h.targetNodeId === from.id);
  if (back) return { yaw: normalizeYaw(back.yaw + Math.PI), pitch: 0 };
  return null;
}

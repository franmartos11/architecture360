import type { TourData, TourLinkHotspot } from '@/types';

// Cómo ir de una vista a otra. Lógica pura: por la flecha si es vecina
// (transición animada); si no (más de una vista de distancia, otra planta u
// otro capítulo), directo: el cambio simple de siempre, sin animación.

export type TransitionLeg = {
  toNodeId: string;
  /** Hacia dónde gira la cámara antes de avanzar (la flecha); null = cambio simple, sin vuelo. */
  via: { yaw: number; pitch: number } | null;
  hotspot: TourLinkHotspot | null;
};

export function planLegs(tour: TourData, fromId: string, toId: string, opts: { reducedMotion: boolean }): TransitionLeg[] {
  if (!opts.reducedMotion) {
    const arrow = tour.nodes.find(n => n.id === fromId)?.linkHotspots?.find(h => h.targetNodeId === toId);
    if (arrow) return [{ toNodeId: toId, via: { yaw: arrow.yaw, pitch: arrow.pitch }, hotspot: arrow }];
  }
  return [{ toNodeId: toId, via: null, hotspot: null }];
}

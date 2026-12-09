import type { TourData } from '@/types';

// Un solo nivel: la panorámica completa. Antes había un nivel liviano
// (1024 px) que se mostraba mientras llegaba la completa, pero en 360 se
// estiraba tanto que se veía pixelado. Ahora el visor espera la completa
// antes de mostrar una escena (ver scene-ready) y la liviana queda solo
// para miniaturas.

export interface PanoramaLevels {
  levels: { width: number }[];
  urlFor: (z: number) => string;
}

export function panoramaLevels(node: { imageUrl: string }): PanoramaLevels {
  return { levels: [{ width: 4096 }], urlFor: () => node.imageUrl };
}

/**
 * Panorámicas completas a precargar desde una escena: los destinos de sus
 * flechas y la siguiente en el orden de pasos, sin repetir y con tope.
 */
export function neighborImageUrls(tour: TourData, nodeId: string, order?: string[], max = 3): string[] {
  const byId = new Map(tour.nodes.map(n => [n.id, n]));
  const current = byId.get(nodeId);
  if (!current) return [];
  const ids: string[] = (current.linkHotspots ?? []).map(h => h.targetNodeId);
  const at = order?.indexOf(nodeId) ?? -1;
  if (order && at >= 0 && at + 1 < order.length) ids.push(order[at + 1]);

  const urls: string[] = [];
  for (const id of ids) {
    if (urls.length >= max) break;
    const node = id === nodeId ? undefined : byId.get(id);
    if (node && !urls.includes(node.imageUrl)) urls.push(node.imageUrl);
  }
  return urls;
}

import type { TourData } from '@/types';

// Carga rápida del visor: con versión liviana, la panorámica tiene dos
// niveles (1024 y 4096). Marzipano fija ("pin") el primero, así que al
// entrar baja solo la liviana de cada escena, y la completa se pide recién
// cuando la escena se muestra. La liviana es "fallbackOnly": solo se ve
// mientras llega la completa; si fuera elegible, en un visor bajo a dpr 1
// Marzipano se quedaría con ella y la completa no se pediría nunca. Sin liviana queda un solo nivel, como antes,
// y no se fija: así no compite con la escena que se está viendo.

export interface PanoramaLevels {
  levels: { width: number; fallbackOnly?: boolean }[];
  urlFor: (z: number) => string;
  pin: boolean;
}

export function panoramaLevels(node: { imageUrl: string; previewUrl?: string }): PanoramaLevels {
  const preview = node.previewUrl;
  if (preview) {
    return { levels: [{ width: 1024, fallbackOnly: true }, { width: 4096 }], urlFor: z => (z === 0 ? preview : node.imageUrl), pin: true };
  }
  return { levels: [{ width: 4096 }], urlFor: () => node.imageUrl, pin: false };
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

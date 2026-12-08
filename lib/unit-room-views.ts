import type { Room, TourData, TourNode } from '@/types';
import { roomViewNodes } from './tour-minimap';
import { previewFields } from './panorama-preview';

// Vistas 360° de los ambientes de una unidad, para la carga en el admin
// (página Ambientes). Funciones puras: devuelven objetos nuevos.
//
// Regla de la casa: nada se pisa ni se pierde de costado. Una 360° que se
// asigna a un ambiente que ya tiene principal entra como vista extra;
// quitar una vista la deja suelta en el recorrido (aparece en la bandeja de
// "Panorámicas sin ambiente"); solo deleteTourNode borra de verdad.

export type RoomViewsResult = { tour: TourData; rooms: Room[] };

const DEFAULT_VIEW = { yaw: 0, pitch: 0, fov: Math.PI / 2 };
const EMPTY: TourData = { initialNodeId: '', nodes: [] };

function uniqueId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  let k = 2;
  while (taken.has(`${base}-${k}`)) k++;
  return `${base}-${k}`;
}

// "Vista 2" lo pone el sistema según el orden; un nombre así no se lleva a
// otro lugar (sería el número de antes). "Mesa", "Sillón" sí viajan.
const AUTO_LABEL = /^Vista \d+$/;
function withOwnLabel(node: TourNode): TourNode {
  if (!node.viewLabel || !AUTO_LABEL.test(node.viewLabel)) return node;
  const next = { ...node };
  delete next.viewLabel;
  return next;
}

function unlink(node: TourNode): TourNode {
  const next = { ...node };
  delete next.roomId;
  delete next.roomLevel;
  return next;
}

export function attachViewToRoom(
  tour: TourData | null,
  rooms: Room[],
  roomId: string,
  levelKey: string,
  source: { url: string } | { nodeId: string },
): RoomViewsResult {
  const current = tour ?? EMPTY;
  const room = rooms.find(r => r.id === roomId);
  if (!room) return { tour: current, rooms };
  const primary = room.tourNodeId ? current.nodes.find(n => n.id === room.tourNodeId) : undefined;
  const count = roomViewNodes(current, room, levelKey).length;
  const taken = new Set(current.nodes.map(n => n.id));

  let base: TourNode;
  let nodes = current.nodes;
  if ('url' in source) {
    const id = uniqueId(primary ? `${primary.id}-v${count + 1}` : room.id, taken);
    base = { id, name: room.name, imageUrl: source.url, ...previewFields(source.url), initialView: DEFAULT_VIEW };
    nodes = [...nodes, base];
  } else {
    const existing = current.nodes.find(n => n.id === source.nodeId);
    if (!existing) return { tour: current, rooms };
    base = existing;
  }

  const own = withOwnLabel(base);
  const label = own.viewLabel || `Vista ${count + 1}`;
  const linked: TourNode = primary
    ? { ...own, roomId: room.id, roomLevel: levelKey, viewLabel: label, name: `${room.name} · ${label}` }
    : { ...unlink(own), name: room.name };

  return {
    tour: {
      initialNodeId: current.initialNodeId || linked.id,
      nodes: nodes.map(n => (n.id === linked.id ? linked : n)),
    },
    rooms: primary ? rooms : rooms.map(r => (r.id === room.id ? { ...r, tourNodeId: linked.id } : r)),
  };
}

export function detachViewFromRoom(tour: TourData, rooms: Room[], roomId: string, levelKey: string, nodeId: string): RoomViewsResult {
  const room = rooms.find(r => r.id === roomId);
  if (!room) return { tour, rooms };
  const views = roomViewNodes(tour, room, levelKey);
  const wasPrimary = room.tourNodeId === nodeId;
  const promoted = wasPrimary ? views.find(v => v.id !== nodeId) : undefined;

  const nodes = tour.nodes.map(n => {
    if (n.id === nodeId) return unlink(n);
    if (promoted && n.id === promoted.id) return { ...unlink(withOwnLabel(n)), name: room.name };
    return n;
  });
  const nextRooms = wasPrimary
    ? rooms.map(r => {
        if (r.id !== roomId) return r;
        const next = { ...r };
        if (promoted) next.tourNodeId = promoted.id;
        else delete next.tourNodeId;
        return next;
      })
    : rooms;
  return { tour: { ...tour, nodes }, rooms: nextRooms };
}

export function incomingLinkCount(tour: TourData, nodeId: string): number {
  return tour.nodes.reduce((sum, n) => sum + (n.id === nodeId ? 0 : (n.linkHotspots ?? []).filter(h => h.targetNodeId === nodeId).length), 0);
}

export function deleteTourNode(tour: TourData, nodeId: string): TourData | null {
  const nodes = tour.nodes
    .filter(n => n.id !== nodeId)
    .map(n => (n.linkHotspots?.some(h => h.targetNodeId === nodeId)
      ? { ...n, linkHotspots: n.linkHotspots.filter(h => h.targetNodeId !== nodeId) }
      : n));
  if (nodes.length === 0) return null;
  return { initialNodeId: tour.initialNodeId === nodeId ? nodes[0].id : tour.initialNodeId, nodes };
}

/** La liviana de la imagen vieja no sirve para la nueva: se reemplaza o se saca. */
export function withImage(n: TourNode, url: string): TourNode {
  // Misma panorámica: su liviana sigue valiendo (puede venir del backfill y no estar en memoria).
  if (n.imageUrl === url) return { ...n };
  const next: TourNode = { ...n, imageUrl: url, ...previewFields(url) };
  if (!previewFields(url).previewUrl) delete next.previewUrl;
  return next;
}

/** Nodo de un ambiente al guardar el flujo guiado: conserva lo que ya tenía y cambia solo la panorámica. */
export function roomTourNode(prev: TourNode | undefined, id: string, name: string, url: string): TourNode {
  if (!prev) return { id, name, imageUrl: url, ...previewFields(url) };
  return withImage({ ...prev, id, name }, url);
}

export function replaceViewImage(tour: TourData, nodeId: string, url: string): TourData {
  return { ...tour, nodes: tour.nodes.map(n => (n.id === nodeId ? withImage(n, url) : n)) };
}

export function addLooseNode(tour: TourData | null, url: string): TourData {
  const current = tour ?? EMPTY;
  const id = uniqueId('suelta', new Set(current.nodes.map(n => n.id)));
  // "Panorámica", "Panorámica 2"…: en la bandeja se distinguen por nombre.
  const names = new Set(current.nodes.map(n => n.name));
  let name = 'Panorámica';
  for (let k = 2; names.has(name); k++) name = `Panorámica ${k}`;
  return {
    initialNodeId: current.initialNodeId || id,
    nodes: [...current.nodes, { id, name, imageUrl: url, ...previewFields(url), initialView: DEFAULT_VIEW }],
  };
}

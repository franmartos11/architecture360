import type { Room, TourData, TourNode, UnitLevel } from '@/types';

// Minimapa del visor 360°: arma, a partir de los planos de ambientes de la
// unidad (una por planta) y de su recorrido, qué se dibuja en el plano
// chico — qué plantas, qué ambientes se pueden tocar y dónde va el punto de
// cada vista. Lógica pura, sin React, para poder testearla aparte.
//
// Un ambiente puede tener varias vistas 360°: la principal es la de
// Room.tourNodeId (como siempre) y las extras son nodos con
// roomId/roomLevel apuntando a ese ambiente.

/** Clave de la planta baja/única (la que vive en roomPlanImage/rooms). */
export const BASE_LEVEL = 'base';

type Point = { x: number; y: number };

export interface MiniMapRoom {
  id: string;
  name: string;
  /** Polígono sobre el plano (%), o null si el ambiente no está delimitado. */
  polygon: Point[] | null;
  /** Vistas del ambiente, la principal primero. */
  nodeIds: string[];
}

export interface MiniMapMarker {
  nodeId: string;
  roomId: string;
  x: number;
  y: number;
  /** Grados (horario desde arriba del plano) hacia donde apunta yaw = 0; null = sin dirección cargada. */
  heading: number | null;
}

export interface MiniMapFloor {
  key: string;
  label: string;
  short: string;
  planImage: string;
  rooms: MiniMapRoom[];
  markers: MiniMapMarker[];
}

export interface MiniMapNodeInfo {
  floorKey: string;
  roomId: string;
  roomName: string;
  /** Posición de la vista dentro del ambiente (0 = la principal). */
  index: number;
  count: number;
  label: string | null;
}

export interface MiniMapModel {
  floors: MiniMapFloor[];
  nodes: Record<string, MiniMapNodeInfo>;
}

export interface MiniMapUnitLike {
  roomPlanImage?: string | null;
  rooms?: Room[] | null;
  levels?: UnitLevel[] | null;
}

const isDrawn = (polygon: Room['polygon']): polygon is Point[] => Array.isArray(polygon) && polygon.length >= 3;

const inPlan = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;

export function polygonCenter(polygon: Point[]): Point {
  return {
    x: polygon.reduce((s, p) => s + p.x, 0) / polygon.length,
    y: polygon.reduce((s, p) => s + p.y, 0) / polygon.length,
  };
}

/** Normaliza un ángulo en grados a [0, 360). */
export function normalizeDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Sigla de una planta extra para el selector: "Planta alta" → "PA", "Piso 2" → "P2". */
export function shortLevelLabel(label: string): string {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return words.map(w => (/^\d+$/.test(w) ? w : w.charAt(0).toUpperCase())).join('').slice(0, 3);
}

/** Planta a la que pertenece una vista extra (sin roomLevel = planta baja). */
export function nodeLevel(node: Pick<TourNode, 'roomLevel'>): string {
  return node.roomLevel || BASE_LEVEL;
}

export function buildMiniMap(
  unit: MiniMapUnitLike,
  tour: TourData | null | undefined,
  labels: { base: string; baseShort: string },
): MiniMapModel | null {
  if (!tour || tour.nodes.length === 0) return null;
  const nodeById = new Map(tour.nodes.map(n => [n.id, n]));
  const assigned = new Set<string>();

  const levels = [
    { key: BASE_LEVEL, label: labels.base, short: labels.baseShort, planImage: unit.roomPlanImage ?? '', rooms: unit.rooms ?? [] },
    ...(unit.levels ?? []).map(l => ({ key: l.id, label: l.label, short: shortLevelLabel(l.label), planImage: l.planImage ?? '', rooms: l.rooms ?? [] })),
  ];

  const floors: MiniMapFloor[] = [];
  const nodes: Record<string, MiniMapNodeInfo> = {};

  for (const level of levels) {
    if (!level.planImage) continue;
    const rooms: MiniMapRoom[] = [];
    const markers: MiniMapMarker[] = [];

    for (const room of level.rooms) {
      const ids: string[] = [];
      const primary = room.tourNodeId;
      if (primary && nodeById.has(primary) && !assigned.has(primary)) ids.push(primary);
      for (const n of tour.nodes) {
        if (n.roomId === room.id && nodeLevel(n) === level.key && !assigned.has(n.id) && !ids.includes(n.id)) ids.push(n.id);
      }
      if (ids.length === 0) continue;
      ids.forEach(id => assigned.add(id));

      const polygon = isDrawn(room.polygon) ? room.polygon : null;
      const roomMarkers: MiniMapMarker[] = [];
      ids.forEach((id, i) => {
        const pp = nodeById.get(id)?.planPoint;
        if (pp && inPlan(pp.x) && inPlan(pp.y)) {
          roomMarkers.push({
            nodeId: id, roomId: room.id, x: pp.x, y: pp.y,
            heading: typeof pp.heading === 'number' && Number.isFinite(pp.heading) ? normalizeDegrees(pp.heading) : null,
          });
        } else if (i === 0 && polygon) {
          // Sin ubicación cargada, la vista principal va al centro del ambiente.
          const c = polygonCenter(polygon);
          roomMarkers.push({ nodeId: id, roomId: room.id, x: c.x, y: c.y, heading: null });
        }
      });
      // Un ambiente sin delimitar y sin vistas ubicadas no tiene nada que dibujar.
      if (!polygon && roomMarkers.length === 0) continue;

      rooms.push({ id: room.id, name: room.name, polygon, nodeIds: ids });
      markers.push(...roomMarkers);
      ids.forEach((id, i) => {
        nodes[id] = {
          floorKey: level.key,
          roomId: room.id,
          roomName: room.name,
          index: i,
          count: ids.length,
          label: nodeById.get(id)?.viewLabel?.trim() || null,
        };
      });
    }

    if (rooms.length > 0) floors.push({ key: level.key, label: level.label, short: level.short, planImage: level.planImage, rooms, markers });
  }

  return floors.length > 0 ? { floors, nodes } : null;
}

/** Vistas de un ambiente (principal + extras) dentro del recorrido, en orden. */
export function roomViewNodes(tour: TourData | null | undefined, room: Pick<Room, 'id' | 'tourNodeId'>, levelKey: string): TourNode[] {
  if (!tour) return [];
  const primary = room.tourNodeId ? tour.nodes.find(n => n.id === room.tourNodeId) : undefined;
  const extras = tour.nodes.filter(n => n.roomId === room.id && nodeLevel(n) === levelKey && n.id !== primary?.id);
  return primary ? [primary, ...extras] : extras;
}

// --- Recorrido paso a paso (la barra de arriba del visor en la propuesta D) ---

export interface TourStepGroup {
  /** Ambiente del minimapa, o null para una vista suelta (sin ambiente en el plano). */
  roomId: string | null;
  name: string;
  nodeIds: string[];
}

export interface TourStepFloor {
  /** Planta del minimapa, o null para el grupo de vistas sueltas del final. */
  key: string | null;
  label: string;
  short: string;
  groups: TourStepGroup[];
}

export interface TourSteps {
  floors: TourStepFloor[];
  /** Todas las vistas en el orden de las flechas anterior/siguiente. */
  order: string[];
}

/**
 * Agrupa las vistas del recorrido por planta y ambiente, en el orden del
 * minimapa. Las que no están en ningún ambiente del plano van al final, cada
 * una con su nombre, para que se pueda llegar a todas.
 */
export function buildTourSteps(model: MiniMapModel, tourNodes: Pick<TourNode, 'id' | 'name'>[]): TourSteps {
  const exists = new Set(tourNodes.map(n => n.id));
  const floors: TourStepFloor[] = model.floors.map(f => ({
    key: f.key,
    label: f.label,
    short: f.short,
    groups: f.rooms
      .map(r => ({ roomId: r.id, name: r.name, nodeIds: r.nodeIds.filter(id => exists.has(id)) }))
      .filter(g => g.nodeIds.length > 0),
  })).filter(f => f.groups.length > 0);

  const loose = tourNodes.filter(n => !model.nodes[n.id]);
  if (loose.length > 0) {
    floors.push({ key: null, label: '', short: '', groups: loose.map(n => ({ roomId: null, name: n.name, nodeIds: [n.id] })) });
  }
  return { floors, order: floors.flatMap(f => f.groups.flatMap(g => g.nodeIds)) };
}

// --- Carga en el admin: qué le falta a la unidad para tener minimapa ---

export interface RoomReadiness {
  roomId: string;
  name: string;
  hasShape: boolean;
  hasView: boolean;
  viewsTotal: number;
  viewsPlaced: number;
}

export interface LevelReadiness {
  key: string;
  label: string;
  hasPlan: boolean;
  rooms: RoomReadiness[];
}

export interface MinimapReadiness {
  levels: LevelReadiness[];
  /** Panorámicas del recorrido que no son de ningún ambiente. */
  looseCount: number;
  /** El minimapa se ve en el sitio (al menos un ambiente con punto). */
  ready: boolean;
  /** Cada planta con ambientes tiene plano, y cada ambiente forma y 360°. */
  complete: boolean;
  missing: { plan: number; shape: number; view: number };
}

/** Plantas de la unidad con sus ambientes: la base y las de `levels`. */
function unitLevels(unit: MiniMapUnitLike): { key: string; label: string; planImage: string; rooms: Room[] }[] {
  return [
    { key: BASE_LEVEL, label: 'Planta baja', planImage: unit.roomPlanImage ?? '', rooms: unit.rooms ?? [] },
    ...(unit.levels ?? []).map(l => ({ key: l.id, label: l.label, planImage: l.planImage ?? '', rooms: l.rooms ?? [] })),
  ];
}

/**
 * Panorámicas sueltas: no son la principal de ningún ambiente (de ninguna
 * planta) ni una vista extra de un ambiente que exista en su planta.
 */
export function looseTourNodes(tour: TourData | null | undefined, levels: { key: string; rooms: Room[] }[]): TourNode[] {
  if (!tour) return [];
  const primaries = new Set(levels.flatMap(l => l.rooms.map(r => r.tourNodeId).filter((id): id is string => !!id)));
  return tour.nodes.filter(n => {
    if (primaries.has(n.id)) return false;
    if (!n.roomId) return true;
    const level = levels.find(l => l.key === nodeLevel(n));
    return !level?.rooms.some(r => r.id === n.roomId);
  });
}

export function minimapReadiness(unit: MiniMapUnitLike, tour: TourData | null | undefined): MinimapReadiness {
  const all = unitLevels(unit);
  const levels: LevelReadiness[] = all
    .filter(l => l.rooms.length > 0 || !!l.planImage)
    .map(l => ({
      key: l.key,
      label: l.label,
      hasPlan: !!l.planImage,
      rooms: l.rooms.map(r => {
        const views = roomViewNodes(tour, r, l.key);
        return {
          roomId: r.id,
          name: r.name,
          hasShape: isDrawn(r.polygon),
          hasView: views.length > 0,
          viewsTotal: views.length,
          viewsPlaced: views.filter(v => !!v.planPoint).length,
        };
      }),
    }));
  const rooms = levels.flatMap(l => l.rooms);
  const missing = {
    plan: levels.filter(l => l.rooms.length > 0 && !l.hasPlan).length,
    shape: rooms.filter(r => !r.hasShape).length,
    view: rooms.filter(r => !r.hasView).length,
  };
  const model = buildMiniMap(unit, tour, { base: 'Planta baja', baseShort: 'PB' });
  return {
    levels,
    looseCount: looseTourNodes(tour, all).length,
    ready: model?.floors.some(f => f.markers.length > 0) ?? false,
    complete: rooms.length > 0 && missing.plan === 0 && missing.shape === 0 && missing.view === 0,
    missing,
  };
}

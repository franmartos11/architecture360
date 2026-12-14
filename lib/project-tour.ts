import type { Project, TourData, Unit } from '@/types';
import { unitPathSegment } from './site-unit';
import { buildMiniMap, buildTourSteps, minimapReadiness, type MiniMapModel } from '@/lib/tour-minimap';
import { getProjectTypeConfig } from '@/lib/project-types';
import { slugify } from '@/lib/slug';

// El recorrido 360° completo del proyecto: espacios comunes, amenities de
// cada torre y una unidad por tipología, en capítulos. Se arma solo con lo
// que ya está cargado; los ajustes del admin (project_tour_settings) solo
// ocultan capítulos o cambian la unidad que se muestra.

export type ProjectTourSource = Pick<
  Project,
  'commonAreasTour' | 'buildings' | 'units' | 'projectType' | 'saleMode' | 'projectTourSettings'
>;

export interface ChapterLabels {
  common: string;
  amenities: string;
}

export const DEFAULT_CHAPTER_LABELS: ChapterLabels = { common: 'Espacios comunes', amenities: 'Amenities' };

export interface TypologyInfo {
  /** `<buildingId>:<modelName normalizado>` (o `<buildingId>:#<código>` si la unidad no tiene tipología). */
  key: string;
  modelName: string;
  buildingId: string;
  /** Unidad que se muestra (la elegida en el admin o la automática). */
  unit: Unit;
  autoUnitDbId: string;
  /** Unidades de la tipología con recorrido, por código. */
  candidates: Unit[];
  /** Unidades disponibles de la tipología en esa torre, tengan o no 360°. */
  available: number;
  /** El precio más bajo de las que están en venta (todas, si el proyecto no muestra estado). */
  fromPrice?: { amount: number; currency: string };
  /** Cuando la unidad no tiene tipología cargada (el capítulo es esa sola unidad): lo que va en
   *  su link después de /unidad/ — el código, o el uuid si el código se repite en el edificio. */
  unitCode?: string;
}

export interface TourChapter {
  id: string;
  kind: 'common' | 'amenities' | 'typology';
  title: string;
  tour: TourData;
  hidden: boolean;
  buildingId?: string;
  typology?: TypologyInfo;
}

const hasNodes = (t: TourData | null | undefined): t is TourData => !!t && Array.isArray(t.nodes) && t.nodes.length > 0;

const normalizeModel = (modelName: string | null | undefined) => (modelName ?? '').trim().toLowerCase();

export function typologyKey(buildingId: string, modelName: string): string {
  return `${buildingId}:${normalizeModel(modelName)}`;
}

export function chapterStartNode(tour: TourData): string {
  return tour.nodes.some(n => n.id === tour.initialNodeId) ? tour.initialNodeId : tour.nodes[0]?.id ?? tour.initialNodeId;
}

const byCode = (a: Unit, b: Unit) => a.id.localeCompare(b.id, 'es', { numeric: true });

function autoRepresentative(candidates: Unit[]): Unit {
  const scored = candidates.map(u => ({ u, ready: minimapReadiness(u, u.tourData).ready, nodes: u.tourData?.nodes.length ?? 0 }));
  scored.sort((a, b) =>
    Number(b.ready) - Number(a.ready)
    || b.nodes - a.nodes
    || a.u.floor - b.u.floor
    || byCode(a.u, b.u));
  return scored[0].u;
}

export function buildProjectTour(project: ProjectTourSource, labels: ChapterLabels = DEFAULT_CHAPTER_LABELS): TourChapter[] {
  const settings = project.projectTourSettings ?? null;
  const hiddenIds = new Set(settings?.hidden ?? []);
  const config = getProjectTypeConfig(project.projectType, project.saleMode);
  const multiTower = project.buildings.length > 1;
  const buildingOrder = new Map(project.buildings.map((b, i) => [b.id, i]));
  const buildingName = new Map(project.buildings.map(b => [b.id, b.name]));

  const used = new Set<string>();
  const uniqueId = (base: string) => {
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };

  const chapters: Omit<TourChapter, 'hidden'>[] = [];

  if (hasNodes(project.commonAreasTour)) {
    chapters.push({ id: uniqueId('espacios-comunes'), kind: 'common', title: labels.common, tour: project.commonAreasTour });
  }

  for (const b of project.buildings) {
    if (!hasNodes(b.amenitiesTour)) continue;
    chapters.push({
      id: uniqueId(`amenities-${b.id}`),
      kind: 'amenities',
      title: multiTower ? `${labels.amenities} · ${b.name}` : labels.amenities,
      tour: b.amenitiesTour,
      buildingId: b.id,
    });
  }

  if (!config.unitIsLand) {
    const groups = new Map<string, { key: string; units: Unit[]; modelName: string; code: string | null; buildingId: string }>();
    for (const u of project.units) {
      const model = normalizeModel(u.modelName);
      const key = model ? typologyKey(u.buildingId, model) : `${u.buildingId}:#${u.id}`;
      const g = groups.get(key);
      if (g) g.units.push(u);
      else groups.set(key, { key, units: [u], modelName: model ? u.modelName.trim() : u.id, code: model ? null : u.id, buildingId: u.buildingId });
    }

    const typologies: { info: TypologyInfo; title: string; base: string }[] = [];
    for (const g of groups.values()) {
      const candidates = g.units.filter(u => hasNodes(u.tourData)).sort(byCode);
      if (candidates.length === 0) continue;
      const available = g.units.filter(u => u.status === 'available').length;
      if (config.showStatus && available === 0) continue;
      const forSale = config.showStatus ? g.units.filter(u => u.status === 'available') : g.units;
      const cheapest = forSale
        .filter(u => typeof u.price === 'number' && u.price > 0)
        .sort((a, b) => (a.price ?? 0) - (b.price ?? 0))[0];
      const auto = autoRepresentative(candidates);
      const chosenDbId = settings?.representatives?.[g.key];
      const unit = candidates.find(u => u.dbId === chosenDbId) ?? auto;
      const tower = buildingName.get(g.buildingId);
      const slug = slugify(g.modelName) || slugify(g.code ?? '') || 'tipologia';
      typologies.push({
        info: {
          key: g.key, modelName: g.modelName, buildingId: g.buildingId, unit, autoUnitDbId: auto.dbId, candidates, available,
          ...(cheapest ? { fromPrice: { amount: cheapest.price!, currency: cheapest.currency ?? 'USD' } } : {}),
          ...(g.code ? { unitCode: unitPathSegment(unit, project.units) } : {}),
        },
        title: multiTower && tower ? `${g.modelName} · ${tower}` : g.modelName,
        base: multiTower ? `${slugify(g.buildingId) || g.buildingId}-${slug}` : slug,
      });
    }

    typologies.sort((a, b) =>
      a.info.unit.totalArea - b.info.unit.totalArea
      || (buildingOrder.get(a.info.buildingId) ?? 0) - (buildingOrder.get(b.info.buildingId) ?? 0)
      || a.title.localeCompare(b.title, 'es'));

    for (const t of typologies) {
      chapters.push({
        id: uniqueId(t.base),
        kind: 'typology',
        title: t.title,
        tour: t.info.unit.tourData as TourData,
        buildingId: t.info.buildingId,
        typology: t.info,
      });
    }
  }

  return chapters.map(c => ({ ...c, hidden: hiddenIds.has(c.id) }));
}

export function visibleChapters(chapters: TourChapter[]): TourChapter[] {
  return chapters.filter(c => !c.hidden);
}

export interface TourEntryParams {
  capitulo?: string;
  escena?: string;
  focus?: string;
  embed?: string;
}

export interface TourEntry {
  mode: 'full' | 'single';
  chapters: TourChapter[];
  chapterId: string;
  nodeId?: string;
}

/** El capítulo que piden los params: ?capitulo=, o la escena (?escena=/?focus=) buscada en espacios comunes. */
export function findTourTarget(all: TourChapter[], params: TourEntryParams): TourChapter | undefined {
  const wanted = params.escena ?? params.focus;
  let target = params.capitulo ? all.find(c => c.id === params.capitulo) : undefined;
  if (!target && wanted) {
    target = all.find(c => c.kind === 'common' && c.tour.nodes.some(n => n.id === wanted));
  }
  return target;
}

/** Qué mostrar en /recorrido según el link: capítulo, escena, focus (viejo) y embed. */
export function resolveTourEntry(all: TourChapter[], params: TourEntryParams): TourEntry | null {
  const wanted = params.escena ?? params.focus;
  const target = findTourTarget(all, params);

  const visible = visibleChapters(all);
  const embed = params.embed === 'true';
  const nodeIn = (c: TourChapter) => (wanted && c.tour.nodes.some(n => n.id === wanted) ? wanted : undefined);

  if (embed || target?.hidden) {
    const chapter = target ?? visible[0];
    if (!chapter) return null;
    return { mode: 'single', chapters: [chapter], chapterId: chapter.id, nodeId: nodeIn(chapter) };
  }

  if (visible.length === 0) return null;
  const chapter = target && visible.includes(target) ? target : visible[0];
  return { mode: 'full', chapters: visible, chapterId: chapter.id, nodeId: nodeIn(chapter) };
}

/**
 * "Ver unidades" de un capítulo de tipología: el listado filtrado por esa
 * tipología (y torre), solo las disponibles si el proyecto muestra estado.
 * Una unidad sin tipología va a su propia ficha: el filtro por tipología la
 * dejaría afuera.
 */
export function typologyUnitsHref(
  basePath: string,
  t: Pick<TypologyInfo, 'modelName' | 'buildingId' | 'unitCode'>,
  multiTower: boolean,
  onlyAvailable = false,
  unitsListHref?: string,
): string {
  if (t.unitCode) return `${basePath}/edificio/${t.buildingId}/unidad/${encodeURIComponent(t.unitCode)}`;
  // Sin listado no hay filtro por modelo: se va al plano de unidades.
  if (unitsListHref) return unitsListHref;
  return `${basePath}/unidades?modelo=${encodeURIComponent(t.modelName)}`
    + (multiTower ? `&edificio=${t.buildingId}` : '')
    + (onlyAvailable ? '&estado=available' : '');
}

/** Un capítulo tal como lo lista el admin (Inmersivo → Recorrido). */
export interface AdminTourChapter {
  id: string;
  kind: TourChapter['kind'];
  title: string;
  hidden: boolean;
  nodeCount: number;
  thumbUrl: string;
  typology?: {
    key: string;
    unitDbId: string;
    autoUnitDbId: string;
    autoCode: string;
    candidates: { dbId: string; code: string }[];
  };
}

export function toAdminChapter(c: TourChapter): AdminTourChapter {
  const start = c.tour.nodes.find(n => n.id === chapterStartNode(c.tour)) ?? c.tour.nodes[0];
  const t = c.typology;
  return {
    id: c.id,
    kind: c.kind,
    title: c.title,
    hidden: c.hidden,
    nodeCount: c.tour.nodes.length,
    thumbUrl: start?.previewUrl ?? start?.imageUrl ?? '',
    ...(t && {
      typology: {
        key: t.key,
        unitDbId: t.unit.dbId,
        autoUnitDbId: t.autoUnitDbId,
        autoCode: t.candidates.find(u => u.dbId === t.autoUnitDbId)?.id ?? '',
        candidates: t.candidates.map(u => ({ dbId: u.dbId, code: u.id })),
      },
    }),
  };
}

/** Un capítulo listo para el visor público (títulos ya traducidos, minimapa y orientación resueltos). */
export interface ChapterView {
  id: string;
  kind: TourChapter['kind'];
  title: string;
  tour: TourData;
  miniMap?: MiniMapModel | null;
  orientationDegrees?: number;
  /**
   * `tower`: con varias torres, el nombre de la torre (el visor muestra "Torre A" con la etiqueta de la tipología).
   * `fromPrice`: "Desde US$ …", solo si el proyecto muestra precios y alguna tiene.
   */
  typology?: { modelName: string; available: number; unitsHref: string; tower?: string; fromPrice?: { amount: number; currency: string } };
}

export interface ChapterViewContext {
  project: Pick<Project, 'buildings' | 'tourOrientationDegrees' | 'projectType' | 'saleMode'>;
  basePath: string;
  /** Con el listado de unidades apagado: adónde llevar "Ver unidades" en lugar de /unidades?modelo=. */
  unitsListHref?: string;
  /** Nombres de la planta baja del minimapa, ya traducidos. */
  miniMapLabels: { base: string; baseShort: string };
}

/** Lo que el visor público necesita de cada capítulo (se arma en el servidor, con i18n). */
export function toChapterView(c: TourChapter, ctx: ChapterViewContext): ChapterView {
  const view: ChapterView = { id: c.id, kind: c.kind, title: c.title, tour: c.tour };
  if (c.kind === 'common') {
    view.orientationDegrees = ctx.project.tourOrientationDegrees;
  } else if (c.kind === 'amenities') {
    view.orientationDegrees = ctx.project.buildings.find(b => b.id === c.buildingId)?.tourOrientationDegrees;
  } else if (c.typology) {
    const unit = c.typology.unit;
    // Igual que la ficha de la unidad (Tour360Tab).
    view.orientationDegrees = unit.orientationDegrees != null ? (360 - unit.orientationDegrees) % 360 : undefined;
    view.miniMap = buildMiniMap(unit, c.tour, ctx.miniMapLabels);
    const config = getProjectTypeConfig(ctx.project.projectType, ctx.project.saleMode);
    view.typology = {
      modelName: c.typology.modelName,
      available: c.typology.available,
      unitsHref: typologyUnitsHref(ctx.basePath, c.typology, ctx.project.buildings.length > 1, config.showStatus, ctx.unitsListHref),
    };
    if (config.showPrice && c.typology.fromPrice) view.typology.fromPrice = c.typology.fromPrice;
    const tower = ctx.project.buildings.length > 1 ? ctx.project.buildings.find(b => b.id === c.buildingId)?.name : undefined;
    if (tower) view.typology.tower = tower;
  }
  return view;
}

/** Un ambiente del recorrido: una o varias vistas 360° del mismo lugar. */
export interface TourRoom {
  /** null = las que solo tienen nombre de archivo (Panorama15): "Otras vistas", o el capítulo si son todas. */
  name: string | null;
  /** Planta del plano, si el ambiente está en él. */
  floor: { key: string; label: string; short: string } | null;
  nodeIds: string[];
}

/** Un nombre que es de archivo, no de ambiente: "Panorama15", "IMG 0042". */
const FILE_NAME = /^(?:panorama|pano|img|image|imagen|dsc|dscn|photo|foto)[\s_-]*\d+$/i;
/** El nombre de la vista es el del archivo, no el de un ambiente: no se muestra. */
export const isFileName = (name: string) => FILE_NAME.test(name.trim());
const sameName = (name: string) => name.trim().toLocaleLowerCase('es');

/**
 * Las vistas de un capítulo agrupadas en ambientes, en el orden del
 * recorrido: primero los ambientes del plano, por planta; después las
 * vistas sueltas, juntando las que se llaman igual ("Pasillo" con dos
 * vistas) o como un ambiente del plano; y al final, juntas y sin nombre,
 * las que tienen nombre de archivo ("Otras vistas"; si son todas así, el
 * capítulo es un solo ambiente sin nombre y la pantalla lo nombra por el
 * capítulo).
 */
export function chapterRooms(chapter: Pick<ChapterView, 'tour' | 'miniMap'>): TourRoom[] {
  const nodes = chapter.tour.nodes;
  const rooms: TourRoom[] = [];
  let loose = nodes;
  if (chapter.miniMap) {
    const steps = buildTourSteps(chapter.miniMap, nodes);
    for (const f of steps.floors) {
      if (f.key === null) continue;
      for (const g of f.groups) rooms.push({ name: g.name, floor: { key: f.key, label: f.label, short: f.short }, nodeIds: g.nodeIds });
    }
    const placed = new Set(rooms.flatMap(r => r.nodeIds));
    loose = nodes.filter(n => !placed.has(n.id));
  }

  // Una vista suelta que se llama como un ambiente del plano va con él (el
  // primero, si el nombre se repite en dos plantas).
  const byName = new Map<string, TourRoom>();
  for (const r of rooms) if (r.name && !byName.has(sameName(r.name))) byName.set(sameName(r.name), r);
  const files: string[] = [];
  for (const n of loose) {
    if (isFileName(n.name)) { files.push(n.id); continue; }
    const key = sameName(n.name);
    const room = byName.get(key);
    if (room) room.nodeIds.push(n.id);
    else {
      const created: TourRoom = { name: n.name.trim(), floor: null, nodeIds: [n.id] };
      byName.set(key, created);
      rooms.push(created);
    }
  }
  if (files.length > 0) rooms.push({ name: null, floor: null, nodeIds: files });
  return rooms;
}

/** Orden de las vistas de un capítulo: ambiente por ambiente (ver chapterRooms). */
export function chapterSteps(chapter: Pick<ChapterView, 'tour' | 'miniMap'>): string[] {
  return chapterRooms(chapter).flatMap(r => r.nodeIds);
}

/** Una parada del recorrido: una vista de un capítulo. */
export interface TourStop {
  chapterIndex: number;
  chapterId: string;
  nodeId: string;
  name: string;
  /** Ambiente de la vista (índice en chapterRooms del capítulo) y su lugar en él. */
  room: number;
  view: number;
  views: number;
}

/** Todas las vistas de todos los capítulos en fila: lo que recorren Anterior y Siguiente. */
export function tourStops(chapters: ChapterView[]): TourStop[] {
  return chapters.flatMap((c, chapterIndex) => {
    const names = new Map(c.tour.nodes.map(n => [n.id, n.name]));
    return chapterRooms(c).flatMap((r, room) => {
      const ids = r.nodeIds.filter(id => names.has(id));
      return ids.map((nodeId, view) => ({ chapterIndex, chapterId: c.id, nodeId, name: names.get(nodeId)!, room, view, views: ids.length }));
    });
  });
}

/** Dónde está el visitante en la fila; una vista fuera del orden cuenta como el principio de su capítulo. */
export function stopIndex(stops: TourStop[], chapterId: string, nodeId: string): number {
  const exact = stops.findIndex(s => s.chapterId === chapterId && s.nodeId === nodeId);
  return exact >= 0 ? exact : stops.findIndex(s => s.chapterId === chapterId);
}

// --- Un solo visor para todo el recorrido ---
// Todas las escenas de todos los capítulos van en el mismo visor, así pasar
// de capítulo es el mismo fundido que pasar de un ambiente a otro. Los ids
// de las escenas se repiten entre capítulos (cada unidad tiene su "living"),
// así que en el visor llevan el capítulo adelante.

const KEY_SEP = '::';

export function sceneKey(chapterId: string, nodeId: string): string {
  return `${chapterId}${KEY_SEP}${nodeId}`;
}

export function splitSceneKey(key: string): { chapterId: string; nodeId: string } | null {
  const at = key.indexOf(KEY_SEP);
  return at < 0 ? null : { chapterId: key.slice(0, at), nodeId: key.slice(at + KEY_SEP.length) };
}

export function mergeChapterTours(chapters: ChapterView[]): TourData {
  const nodes = chapters.flatMap(c => c.tour.nodes.map(n => ({
    ...n,
    id: sceneKey(c.id, n.id),
    linkHotspots: n.linkHotspots?.map(h => ({ ...h, targetNodeId: sceneKey(c.id, h.targetNodeId) })),
  })));
  const first = chapters[0];
  return { initialNodeId: first ? sceneKey(first.id, chapterStartNode(first.tour)) : '', nodes };
}

export function prefixMiniMap(model: MiniMapModel, chapterId: string): MiniMapModel {
  const key = (id: string) => sceneKey(chapterId, id);
  return {
    floors: model.floors.map(f => ({
      ...f,
      rooms: f.rooms.map(r => ({ ...r, nodeIds: r.nodeIds.map(key) })),
      markers: f.markers.map(m => ({ ...m, nodeId: key(m.nodeId) })),
    })),
    nodes: Object.fromEntries(Object.entries(model.nodes).map(([id, info]) => [key(id), info])),
  };
}

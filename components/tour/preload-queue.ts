import type { TourData } from '@/types';
import { splitSceneKey } from '@/lib/project-tour';
import { neighborImageUrls } from './panorama-levels';
import { NEIGHBOR_MAX } from './transition-math';

// Precarga de fondo del recorrido entero: primero las completas vecinas,
// después las livianas de todas las vistas y después las completas de todas,
// de la más cercana a la más lejana. Una sola cola por página y de a una
// descarga por vez, para no competir con la imagen que se está esperando.
// Solo llena la caché del navegador: Marzipano la reusa al pedirla igual
// (crossOrigin anonymous).

export type PreloadItem = { url: string; kind: 'full' | 'preview' };

const chapterOf = (id: string) => splitSceneKey(id)?.chapterId ?? '';

/**
 * Todas las vistas menos la actual, de la más cercana a la más lejana: las
 * de su capítulo primero (por saltos de flecha; las que no se alcanzan,
 * después), y las de otros capítulos según el orden de pasos contando hacia
 * adelante desde la actual.
 */
export function proximityOrder(tour: TourData, currentId: string, stepOrder: string[]): string[] {
  const byId = new Map(tour.nodes.map(n => [n.id, n]));
  const hops = new Map<string, number>([[currentId, 0]]);
  let frontier = [currentId];
  while (frontier.length) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const h of byId.get(id)?.linkHotspots ?? []) {
        if (hops.has(h.targetNodeId) || !byId.has(h.targetNodeId)) continue;
        hops.set(h.targetNodeId, hops.get(id)! + 1);
        next.push(h.targetNodeId);
      }
    }
    frontier = next;
  }

  const stepAt = new Map(stepOrder.map((id, i) => [id, i]));
  const here = stepAt.get(currentId) ?? 0;
  const n = Math.max(1, stepOrder.length);
  const forward = (id: string) => {
    const at = stepAt.get(id);
    return at == null ? Infinity : (at - here + n) % n;
  };
  const near = (id: string) => {
    const at = stepAt.get(id);
    return at == null ? Infinity : Math.abs(at - here);
  };
  const chapter = chapterOf(currentId);
  const tourIndex = new Map(tour.nodes.map((nd, i) => [nd.id, i]));

  return tour.nodes
    .map(nd => nd.id)
    .filter(id => id !== currentId)
    .sort((a, b) => {
      const ca = chapterOf(a) === chapter ? 0 : 1;
      const cb = chapterOf(b) === chapter ? 0 : 1;
      if (ca !== cb) return ca - cb;
      if (ca === 0) {
        const ha = hops.get(a) ?? Infinity;
        const hb = hops.get(b) ?? Infinity;
        if (ha !== hb) return ha - hb;
        if (near(a) !== near(b)) return near(a) - near(b);
      } else if (forward(a) !== forward(b)) {
        return forward(a) - forward(b);
      }
      return tourIndex.get(a)! - tourIndex.get(b)!;
    });
}

export function preloadPlan(tour: TourData, currentId: string, stepOrder: string[], opts: { saveData: boolean }): PreloadItem[] {
  const byId = new Map(tour.nodes.map(n => [n.id, n]));
  const order = proximityOrder(tour, currentId, stepOrder).map(id => byId.get(id)!);
  const items: PreloadItem[] = [];
  const seen = new Set<string>();
  const add = (url: string | undefined, kind: PreloadItem['kind']) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    items.push({ url, kind });
  };
  // La actual ya la pidió el visor: no se precarga.
  seen.add(byId.get(currentId)?.imageUrl ?? '');
  for (const url of neighborImageUrls(tour, currentId, stepOrder, NEIGHBOR_MAX)) add(url, 'full');
  for (const node of order) add(node.previewUrl, 'preview');
  // Las PNG son las que todavía no pasaron por compress:panoramas (~11 MB
  // cada una): esas se bajan solo como vecinas, no en la precarga total.
  if (!opts.saveData) for (const node of order) if (!isUncompressed(node.imageUrl)) add(node.imageUrl, 'full');
  return items;
}

function isUncompressed(url: string): boolean {
  return /\.png$/i.test(url.split(/[?#]/)[0]);
}

export interface PreloadQueue {
  /** Este visor pasa a ser el que manda, y su plan reemplaza al anterior. */
  setPlan(owner: string, items: PreloadItem[]): void;
  /** Al desmontarse un visor: si era el que mandaba, la cola se frena. */
  remove(owner: string): void;
  /** Mientras hay una transición en curso. */
  pause(): void;
  resume(): void;
  isLoaded(url: string): boolean;
}

export function createPreloadQueue(load: (url: string) => Promise<void>): PreloadQueue {
  let owner: string | null = null;
  let plan: PreloadItem[] = [];
  let paused = false;
  let inFlight = false;
  const loaded = new Set<string>();
  const failed = new Set<string>();

  const pump = () => {
    if (paused || inFlight || owner == null) return;
    const item = plan.find(i => !loaded.has(i.url) && !failed.has(i.url));
    if (!item) return;
    inFlight = true;
    const done = (ok: boolean) => {
      (ok ? loaded : failed).add(item.url);
      inFlight = false;
      pump();
    };
    load(item.url).then(() => done(true), () => done(false));
  };

  return {
    setPlan(nextOwner, items) {
      owner = nextOwner;
      plan = items;
      pump();
    },
    remove(gone) {
      if (owner !== gone) return;
      owner = null;
      plan = [];
    },
    pause() { paused = true; },
    resume() {
      paused = false;
      pump();
    },
    isLoaded: url => loaded.has(url),
  };
}

function loadImage(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Igual que la pide Marzipano: si no, el navegador no reusa la descarga.
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`no se pudo precargar ${url}`));
    img.src = url;
  });
}

/** La cola de la página: la comparten todos los visores (el comparador tiene dos). */
export const preloadQueue = createPreloadQueue(loadImage);

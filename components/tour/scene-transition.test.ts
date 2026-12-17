// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Scene } from 'marzipano';
import { createTransitionRunner, type TransitionDeps } from './scene-transition';
import { animateView } from './camera-tween';
import { PREVIEW_SWAP_MS, LOADING_HINT_MS, REDUCED_FADE_MS } from './transition-math';
import { planFlight } from './flight';
import { SCENE_READY_TIMEOUT_MS } from './scene-ready';
import type { TransitionLeg } from './tour-path';

const PUSH_MS = 600; // solo para animateView
const REST = { yaw: 0, pitch: 0, fov: Math.PI / 2 };
/** Cuándo empieza el corte con la flecha de prueba (yaw 1) desde la vista de reposo. */
const CUT = planFlight(REST, [{ via: { yaw: 1, pitch: 0 }, enter: REST }]).cutStartMs(0);
const FLIGHT = planFlight(REST, [{ via: { yaw: 1, pitch: 0 }, enter: REST }]).durationMs;

// Escenas de mentira con lo que usan whenSceneReady y el runner.
type Params = { yaw: number; pitch: number; fov: number };
/** Límite del visor de mentira (como el de Marzipano en pantalla ancha): null = sin límite. */
const limit = { normal: null as number | null, wide: false };
class FakeView {
  params: Params;
  history: Params[] = [];
  constructor(p: Params) { this.params = { ...p }; }
  yaw() { return this.params.yaw; }
  pitch() { return this.params.pitch; }
  fov() { return this.params.fov; }
  setParameters(p: Partial<Params>) {
    this.params = { ...this.params, ...p };
    if (limit.normal != null && !limit.wide) this.params.fov = Math.min(this.params.fov, limit.normal);
    this.history.push({ ...this.params });
  }
}

const world = { current: null as FakeScene | null, switches: [] as Array<{ id: string; ms: number }> };

class FakeScene {
  pins = 0;
  loaded = false;
  onLoad: Array<() => void> = [];
  opacity = 1;
  hotspotsEl = document.createElement('div');
  view_: FakeView;
  constructor(public id: string, p: Params = { yaw: 0, pitch: 0, fov: Math.PI / 2 }) { this.view_ = new FakeView(p); }
  view() { return this.view_; }
  load() { this.loaded = true; this.onLoad.slice().forEach(l => l()); }
  listLayers() { return [{ setEffects: (e: { opacity?: number }) => { if (e.opacity != null) this.opacity = e.opacity; } }]; }
  hotspotContainer() { return { domElement: () => this.hotspotsEl }; }
  switchTo(opts: { transitionDuration?: number; transitionUpdate?: (t: number, n: unknown, o: unknown) => void } = {}, done?: () => void) {
    const ms = opts.transitionDuration ?? 0;
    const old = world.current;
    world.current = this;
    world.switches.push({ id: this.id, ms });
    opts.transitionUpdate?.(0, this, old);
    setTimeout(() => { opts.transitionUpdate?.(1, this, old); done?.(); }, ms);
  }
  layer() {
    return {
      pinFirstLevel: () => { this.pins += 1; },
      unpinFirstLevel: () => { if (!this.pins) throw new Error('no fijada'); this.pins -= 1; },
      geometry: () => ({ levelList: [{}], levelTiles: () => [{}] }),
      textureStore: () => ({
        query: () => ({ hasTexture: this.loaded }),
        addEventListener: (ev: string, l: () => void) => { if (ev === 'textureLoad') this.onLoad.push(l); },
        removeEventListener: (ev: string, l: () => void) => { if (ev === 'textureLoad') this.onLoad = this.onLoad.filter(x => x !== l); },
      }),
    };
  }
}

function setup(opts: { reduced?: boolean; previews?: string[] } = {}) {
  const scenes: Record<string, FakeScene> = {};
  for (const id of ['A', 'B', 'C', 'D']) scenes[id] = new FakeScene(id);
  scenes.A.loaded = true;
  world.current = scenes.A;
  world.switches = [];
  const previews: Record<string, FakeScene> = {};
  const calls = { blur: [] as boolean[], hint: [] as boolean[], arrive: [] as string[], dropped: [] as string[], queue: [] as boolean[], autorotate: [] as boolean[], previewAsked: [] as string[], wide: [] as boolean[] };
  const deps: TransitionDeps = {
    sceneFor: id => scenes[id] as unknown as Scene,
    previewSceneFor: id => {
      calls.previewAsked.push(id);
      if (!opts.previews?.includes(id)) return null;
      previews[id] ??= Object.assign(new FakeScene(`${id}-preview`), { loaded: true });
      return previews[id] as unknown as Scene;
    },
    dropPreviewScene: id => { calls.dropped.push(id); delete previews[id]; },
    currentScene: () => world.current as unknown as Scene,
    restView: () => ({ yaw: 0.1, pitch: 0, fov: Math.PI / 2 }),
    setBlur: on => calls.blur.push(on),
    setLoadingHint: on => calls.hint.push(on),
    setWideFov: on => { calls.wide.push(on); limit.wide = on; },
    pauseAutorotate: p => calls.autorotate.push(p),
    pauseQueue: p => calls.queue.push(p),
    reducedMotion: () => !!opts.reduced,
    onArrive: id => calls.arrive.push(id),
  };
  return { scenes, previews, calls, runner: createTransitionRunner(deps) };
}

const arrow = (to: string, yaw = 1): TransitionLeg => ({ toNodeId: to, via: { yaw, pitch: 0 }, hotspot: { yaw, pitch: 0, targetNodeId: to } });
const flush = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  limit.normal = null;
  limit.wide = false;
});

describe('animateView', () => {
  it('cruza ±π por el lado corto y dura lo pedido', async () => {
    const view = new FakeView({ yaw: 3.0, pitch: 0, fov: 1 });
    const t = animateView(view, { yaw: -3.0, pitch: 0, fov: 1 }, PUSH_MS);
    let finished = false;
    void t.done.then(v => { finished = v; });
    await flush(PUSH_MS - 50);
    expect(finished).toBe(false);
    await flush(100);
    expect(finished).toBe(true);
    // Nunca pasa por 0: va de 3.0 hacia 3.28 (= −3.0 + 2π).
    for (const p of view.history) expect(Math.abs(p.yaw)).toBeGreaterThan(2.9);
  });
  it('solo toca los canales pedidos (dos animaciones a la vez no se pisan)', async () => {
    const view = new FakeView({ yaw: 0, pitch: 0, fov: 1 });
    const zoom = animateView(view, { fov: 0.5 }, 300);
    const turn = animateView(view, { yaw: 1, pitch: 0.2 }, 300);
    await flush(350);
    await Promise.all([zoom.done, turn.done]);
    expect(view.params).toEqual({ yaw: 1, pitch: 0.2, fov: 0.5 });
    for (const p of view.history) expect(Number.isFinite(p.yaw) && Number.isFinite(p.fov)).toBe(true);
  });
  it('cancel frena los cuadros siguientes', async () => {
    const view = new FakeView({ yaw: 0, pitch: 0, fov: 1 });
    const t = animateView(view, { yaw: 1, pitch: 0, fov: 1 }, PUSH_MS);
    await flush(100);
    t.cancel();
    const n = view.history.length;
    await flush(PUSH_MS);
    expect(view.history.length).toBe(n);
    await expect(t.done).resolves.toBe(false);
  });
});

const opacityOf = (scene: FakeScene) => scene.hotspotsEl.style.opacity;

describe('createTransitionRunner', () => {
  it('el movimiento arranca en el acto aunque el destino no esté cargado, y las flechas se apagan', async () => {
    const { scenes, calls, runner } = setup();
    runner.go([arrow('B')], null);
    await flush(50);
    expect(scenes.A.view_.history.length).toBeGreaterThan(0);
    expect(scenes.B.loaded).toBe(false);
    expect(opacityOf(scenes.A)).toBe('0');
    expect(calls.wide).toEqual([true]);
  });

  it('destino listo: un solo corte, aterriza mirando hacia donde iba, en su fov de reposo, con las flechas prendidas', async () => {
    const { scenes, calls, runner } = setup();
    scenes.B.loaded = true;
    runner.go([arrow('B')], { yaw: 0.8, pitch: 0 });
    await flush(CUT + 20);
    expect(world.switches.map(s => s.id)).toEqual(['B']);
    expect(calls.arrive).toEqual(['B']);
    await flush(FLIGHT + 600);
    expect(scenes.B.view_.params.yaw).toBeCloseTo(0.8);
    expect(scenes.B.view_.params.fov).toBeCloseTo(Math.PI / 2);
    expect(opacityOf(scenes.B)).toBe('1');
    expect(scenes.B.opacity).toBe(1);
    expect(scenes.B.pins).toBe(0);
    expect(calls.queue).toEqual([true, false]);
    expect(calls.autorotate).toEqual([true, false]);
    expect(calls.wide).toEqual([true, false]);
  });

  it('nunca zoom-out: la escena nueva solo se acerca hasta su fov de reposo', async () => {
    const { scenes, runner } = setup();
    scenes.B.loaded = true;
    runner.go([arrow('B', 0.05)], null);
    await flush(3000);
    const fovs = scenes.B.view_.history.map(p => p.fov);
    expect(fovs[0]).toBeGreaterThan(Math.PI / 2 + 0.1); // entra más abierta
    for (let i = 1; i < fovs.length; i++) expect(fovs[i]).toBeLessThanOrEqual(fovs[i - 1] + 1e-9);
    expect(fovs.at(-1)).toBeCloseTo(Math.PI / 2);
  });

  it('pantalla ancha: la nueva entra más abierta que el límite normal y aterriza justo en él (nada salta al soltar el límite)', async () => {
    const { scenes, runner } = setup();
    limit.normal = 1.2; // el visor recorta el initialView (π/2) a 1,2
    scenes.A.view_.params.fov = 1.2;
    scenes.B.loaded = true;
    runner.go([arrow('B', 0.05)], null);
    await flush(3000);
    const fovs = scenes.B.view_.history.map(p => p.fov);
    expect(Math.max(...fovs)).toBeGreaterThan(1.3);
    expect(scenes.B.view_.params.fov).toBeCloseTo(1.2);
    for (let i = 1; i < fovs.length; i++) expect(fovs[i]).toBeLessThanOrEqual(fovs[i - 1] + 1e-9);
  });

  it('sin flecha (salto de más de una vista): sin vuelo, espera la nítida y un fundido simple de 1 s, como antes', async () => {
    const { scenes, calls, runner } = setup({ previews: ['B'] });
    runner.go([{ toNodeId: 'B', via: null, hotspot: null }], null);
    await flush(1500);
    expect(scenes.A.view_.history).toEqual([]); // la cámara no se mueve
    expect(world.switches).toEqual([]); // ni liviana: espera la nítida
    scenes.B.load();
    await flush(10);
    expect(world.switches).toEqual([{ id: 'B', ms: REDUCED_FADE_MS }]);
    expect(calls.arrive).toEqual(['B']);
    expect(calls.previewAsked).toEqual([]);
    expect(calls.wide).not.toContain(true);
    expect(scenes.B.view_.params.yaw).toBeCloseTo(0.1);
  });

  it('no está lista pero hay liviana: entra la liviana desenfocada y al llegar la nítida la reemplaza', async () => {
    const { scenes, calls, runner } = setup({ previews: ['B'] });
    runner.go([arrow('B')], null);
    await flush(CUT + 20);
    expect(world.switches.map(s => s.id)).toEqual(['B-preview']);
    expect(calls.blur).toEqual([true]);
    await flush(FLIGHT);
    scenes.B.load();
    await flush(10);
    expect(world.switches.at(-1)).toEqual({ id: 'B', ms: PREVIEW_SWAP_MS });
    await flush(PREVIEW_SWAP_MS + 600);
    expect(calls.blur.at(-1)).toBe(false);
    expect(calls.dropped).toContain('B');
    expect(calls.arrive).toEqual(['B']);
    expect(scenes.B.view_.params.fov).toBeCloseTo(Math.PI / 2);
  });

  it('la nítida llega en pleno vuelo (antes del corte): entra la nítida, sin liviana', async () => {
    const { scenes, calls, runner } = setup({ previews: ['B'] });
    runner.go([arrow('B')], null);
    await flush(CUT / 2);
    scenes.B.load();
    await flush(FLIGHT);
    expect(world.switches.map(s => s.id)).toEqual(['B']);
    expect(calls.blur).not.toContain(true);
  });

  it('la nítida llega mientras entra la liviana: termina de aterrizar y recién ahí cambia', async () => {
    const { scenes, previews, runner } = setup({ previews: ['B'] });
    runner.go([arrow('B')], null);
    await flush(CUT + 50);
    scenes.B.load();
    await flush(50);
    expect(world.switches.map(s => s.id)).toEqual(['B-preview']);
    await flush(FLIGHT);
    expect(world.switches.map(s => s.id)).toEqual(['B-preview', 'B']);
    expect(previews.B?.opacity ?? 1).toBe(1);
  });

  it('sin liviana: la cámara frena suave y sigue avanzando apenas; el cartel recién a los 2,5 s; al llegar, vuela y aterriza', async () => {
    const { scenes, calls, runner } = setup();
    runner.go([arrow('B')], null);
    await flush(1500);
    const a = scenes.A.view_.params.fov;
    await flush(700);
    const b = scenes.A.view_.params.fov;
    expect(b).toBeLessThan(a); // no se congela
    expect(a - b).toBeLessThan(0.05); // despacio
    expect(calls.hint).not.toContain(true);
    await flush(LOADING_HINT_MS - 2200 + 20);
    expect(calls.hint).toEqual([true]);
    scenes.B.load();
    await flush(10);
    expect(calls.hint.at(-1)).toBe(true);
    await flush(2000);
    expect(world.switches.map(s => s.id)).toEqual(['B']);
    expect(calls.hint.at(-1)).toBe(false);
    expect(scenes.B.view_.params.fov).toBeCloseTo(Math.PI / 2);
  });

  it('una panorámica que nunca llega: se muestra igual al vencer la espera, sin quedar desenfocada ni con el cartel', async () => {
    const { calls, runner } = setup({ previews: ['B'] });
    runner.go([arrow('B')], null);
    await flush(SCENE_READY_TIMEOUT_MS + 3000);
    expect(world.switches.map(s => s.id)).toEqual(['B-preview', 'B']);
    expect(calls.blur.at(-1)).toBe(false);
    expect(calls.hint.at(-1)).toBe(false);
  });

  it('una que nunca llega y sin liviana: igual se muestra al vencer la espera', async () => {
    const { calls, runner } = setup();
    runner.go([arrow('B')], null);
    await flush(SCENE_READY_TIMEOUT_MS + 3000);
    expect(world.switches.map(s => s.id)).toEqual(['B']);
    expect(calls.hint.at(-1)).toBe(false);
    expect(calls.wide.at(-1)).toBe(false);
  });

  it('toques rápidos: gana el último, sin pins ni livianas colgadas', async () => {
    const { scenes, calls, runner } = setup({ previews: ['B'] });
    runner.go([arrow('B')], null);
    await flush(CUT + 20); // ya entró la liviana de B
    runner.go([arrow('C')], null);
    scenes.C.load();
    await flush(3000);
    scenes.B.load(); // llega tarde: no tiene que mostrarse
    await flush(1000);
    expect(world.switches.map(s => s.id)).toEqual(['B-preview', 'C']);
    expect(calls.arrive).toEqual(['B', 'C']);
    expect(scenes.B.pins).toBe(0);
    expect(scenes.C.pins).toBe(0);
    expect(calls.dropped).toContain('B');
    expect(calls.blur.at(-1)).toBe(false);
    expect(calls.queue.at(-1)).toBe(false);
    expect(calls.wide.at(-1)).toBe(false);
  });

  it('dispose a mitad del vuelo: no se mueve más la cámara y no queda nada fijado', async () => {
    const { scenes, calls, runner } = setup();
    runner.go([arrow('B')], null);
    await flush(100);
    runner.dispose();
    const n = scenes.A.view_.history.length;
    await flush(3000);
    expect(scenes.A.view_.history.length).toBe(n);
    expect(scenes.B.pins).toBe(0);
    expect(world.switches).toEqual([]);
    expect(calls.queue.at(-1)).toBe(false);
  });

  it('caminata de tres tramos: un solo vuelo por B y C (flechas apagadas) hasta D', async () => {
    const { scenes, calls, runner } = setup();
    scenes.B.loaded = true;
    scenes.C.loaded = true;
    scenes.D.loaded = true;
    runner.go([arrow('B', 0.5), arrow('C', 0.6), arrow('D', 0.7)], null);
    await flush(4000);
    expect(world.switches.map(s => s.id)).toEqual(['B', 'C', 'D']);
    expect(opacityOf(scenes.B)).toBe('0');
    expect(opacityOf(scenes.C)).toBe('0');
    expect(opacityOf(scenes.D)).toBe('1');
    expect(calls.arrive).toEqual(['D']);
    // En B ya se entra mirando hacia la flecha que sigue.
    expect(scenes.B.view_.history[0].yaw).toBeCloseTo(0.6);
    expect(scenes.D.pins).toBe(0);
  });

  it('caminata: una intermedia que todavía no llegó frena el vuelo y sigue cuando llega', async () => {
    const { scenes, calls, runner } = setup();
    scenes.D.loaded = true;
    scenes.C.loaded = true;
    runner.go([arrow('B', 0.05), arrow('C', 0.05), arrow('D', 0.05)], null);
    await flush(1500);
    expect(world.switches).toEqual([]);
    scenes.B.load();
    await flush(4000);
    expect(world.switches.map(s => s.id)).toEqual(['B', 'C', 'D']);
    expect(calls.arrive).toEqual(['D']);
  });

  it('movimiento reducido: sin vuelo, sin liviana, un solo fundido de 1000 ms', async () => {
    const { scenes, calls, runner } = setup({ reduced: true, previews: ['B'] });
    runner.go([arrow('B')], null);
    await flush(100);
    expect(world.switches).toEqual([]);
    scenes.B.load();
    await flush(10);
    expect(scenes.A.view_.history).toEqual([]);
    expect(world.switches).toEqual([{ id: 'B', ms: REDUCED_FADE_MS }]);
    expect(calls.previewAsked).toEqual([]);
  });

  it('volver a la que está a la vista mientras avanzaba: se acomoda suave a su vista de reposo, sin corte', async () => {
    const { scenes, runner } = setup();
    runner.go([arrow('B', 0.05)], null);
    await flush(500);
    expect(scenes.A.view_.params.fov).toBeLessThan(Math.PI / 2 - 0.05);
    runner.go([{ toNodeId: 'A', via: null, hotspot: null }], null);
    await flush(50);
    expect(scenes.A.view_.params.fov).toBeLessThan(Math.PI / 2 - 0.05); // sin salto
    await flush(1500);
    expect(world.switches).toEqual([]);
    expect(scenes.A.view_.params.fov).toBeCloseTo(Math.PI / 2);
    expect(scenes.A.view_.params.yaw).toBeCloseTo(0.1);
    expect(opacityOf(scenes.A)).toBe('1');
    expect(runner.destination()).toBeNull();
  });

  it('destination(): adónde va mientras se mueve; null en reposo', async () => {
    const { scenes, runner } = setup({ previews: ['B'] });
    expect(runner.destination()).toBeNull();
    runner.go([arrow('B')], null);
    expect(runner.destination()).toBe('B');
    await flush(FLIGHT + 100);
    expect(runner.destination()).toBe('B'); // con la liviana a la vista sigue yendo
    scenes.B.load();
    await flush(PREVIEW_SWAP_MS + 100);
    expect(runner.destination()).toBeNull();
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';

// Marzipano de mentira: alcanza con poder mover la cámara, disparar
// 'viewChange' como lo hace el visor real y decidir cuándo "llega" cada
// panorámica (fijar el nivel la carga; con autoLoad, enseguida).
type FakeScene = {
  pins: number;
  loaded: boolean;
  shown: number;
  /** Veces que se movió su cámara (setParameters). */
  viewSets: number;
  obj?: unknown;
  levels: unknown;
  urlFor: (tile: { z: number }) => { url: string };
  onLoad: Array<() => void>;
};
const pano = vi.hoisted(() => ({
  yaw: 0,
  /** Visores creados y no destruidos. */
  live: 0,
  viewChange: [] as Array<() => void>,
  scenes: [] as FakeScene[],
  hotspots: [] as HTMLElement[],
  autoLoad: true,
  current: null as FakeScene | null,
  load(scene: FakeScene) {
    scene.loaded = true;
    scene.onLoad.slice().forEach(l => l());
  },
}));
vi.mock('marzipano', () => {
  class Viewer {
    constructor() { pano.live += 1; }
    addEventListener(event: string, listener: () => void) { if (event === 'viewChange') pano.viewChange.push(listener); }
    removeEventListener() {}
    createScene(opts: { pinFirstLevel?: boolean; geometry: { levels: unknown }; source: { fn: (tile: { z: number }) => { url: string } } }) {
      const entry: FakeScene = { pins: opts.pinFirstLevel ? 1 : 0, loaded: false, shown: 0, viewSets: 0, levels: opts.geometry.levels, urlFor: opts.source.fn, onLoad: [] };
      pano.scenes.push(entry);
      const params = { yaw: 0, pitch: 0, fov: Math.PI / 2 };
      const hotspotEl = document.createElement('div');
      const obj = {
        switchTo: (o?: { transitionUpdate?: (t: number, n: unknown, old: unknown) => void }, done?: () => void) => {
          entry.shown += 1;
          pano.current = entry;
          o?.transitionUpdate?.(1, obj, null);
          pano.viewChange.forEach(l => l());
          done?.();
        },
        hotspotContainer: () => ({ createHotspot(el: HTMLElement) { pano.hotspots.push(el); }, domElement: () => hotspotEl }),
        listLayers: () => [{ setEffects() {} }],
        view: () => ({
          yaw: () => params.yaw,
          pitch: () => params.pitch,
          fov: () => params.fov,
          setParameters(p: Partial<typeof params>) { Object.assign(params, p); entry.viewSets += 1; },
        }),
        layer: () => ({
          pinFirstLevel() { entry.pins += 1; if (pano.autoLoad) pano.load(entry); },
          unpinFirstLevel() { if (!entry.pins) throw new Error('no fijada'); entry.pins -= 1; },
          geometry: () => ({ levelList: [{}], levelTiles: () => [{}] }),
          textureStore: () => ({
            query: () => ({ hasTexture: entry.loaded }),
            addEventListener(event: string, l: () => void) { if (event === 'textureLoad') entry.onLoad.push(l); },
            removeEventListener(event: string, l: () => void) { if (event === 'textureLoad') entry.onLoad = entry.onLoad.filter(x => x !== l); },
          }),
        }),
      };
      entry.obj = obj;
      return obj;
    }
    scene() { return pano.current?.obj ?? null; }
    destroyScene() {}
    view() { return { yaw: () => pano.yaw }; }
    setIdleMovement() {}
    startMovement() {}
    stopMovement() {}
    breakIdleMovement() {}
    updateSize() {}
    destroy() { pano.live -= 1; }
  }
  class RectilinearView { static limit = { traditional: () => ({}) }; }
  class EquirectGeometry { constructor(public levels: unknown) {} }
  class ImageUrlSource { constructor(public fn: (tile: { z: number }) => { url: string }) {} }
  return { default: { Viewer, RectilinearView, EquirectGeometry, ImageUrlSource, autorotate: () => ({}) } };
});

import VirtualTour from './VirtualTour';
import { TourTransitionsProvider } from '@/lib/tour-transitions-context';
import { preloadQueue, preloadPlan } from './preload-queue';

/** Movimiento reducido: el cambio es solo el fundido (rápido y sin animación), para los tests que no miran la transición. */
const reduceMotion = (on: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: on && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
};

const moveCamera = (yawRad: number) => act(() => {
  pano.yaw = yawRad;
  pano.viewChange.forEach(l => l());
});

describe('VirtualTour: seguimiento de la cámara', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    cleanup();
    pano.yaw = 0;
    pano.live = 0;
    pano.viewChange = [];
    pano.scenes = [];
    pano.hotspots = [];
    pano.autoLoad = true;
    pano.current = null;
    reduceMotion(true);
    vi.restoreAllMocks();
  });

  it('el indicador de sol se mueve cuando cambia la vista (sin bucle por frame)', async () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    render(<VirtualTour imageUrl="https://a.com/p.jpg" orientationDegrees={0} sunAzimuths={{ sunriseAzimuth: 90, sunsetAzimuth: 270 }} />);
    const sunrise = await screen.findByTitle('Sale el sol');
    await waitFor(() => expect(sunrise.style.transform).not.toBe(''));
    const before = sunrise.style.transform;
    moveCamera(Math.PI / 2);
    expect(sunrise.style.transform).not.toBe(before);
    expect(raf).not.toHaveBeenCalled();
    raf.mockRestore();
  });

  it('avisa el yaw a onYawChange en cada cambio de vista', async () => {
    const onYawChange = vi.fn();
    render(<VirtualTour imageUrl="https://a.com/p.jpg" onYawChange={onYawChange} />);
    await waitFor(() => expect(pano.viewChange.length).toBeGreaterThan(0));
    moveCamera(1.25);
    expect(onYawChange).toHaveBeenLastCalledWith(1.25);
  });

  it('unmounting while Marzipano is still loading leaves no viewer behind (no stacked viewers)', async () => {
    const { unmount } = render(<VirtualTour imageUrl="https://a.com/p.jpg" />);
    unmount();
    await new Promise(r => setTimeout(r, 20));
    expect(pano.live).toBe(0);
  });

  it('only the full panorama, even when there is a preview: the 1024 px one looked pixelated in 360', async () => {
    const tour = {
      initialNodeId: 'a',
      nodes: [{ id: 'a', name: 'A', imageUrl: 'https://a.com/a.jpg', previewUrl: 'https://a.com/a-preview.jpg' }],
    };
    render(<VirtualTour tourData={tour} />);
    await waitFor(() => expect(pano.scenes).toHaveLength(1));
    expect(pano.scenes[0].levels).toEqual([{ width: 4096 }]);
    expect(pano.scenes[0].urlFor({ z: 0 }).url).toBe('https://a.com/a.jpg');
  });

  it('the loading veil stays until the first panorama is sharp', async () => {
    pano.autoLoad = false;
    render(<VirtualTour imageUrl="https://a.com/p.jpg" />);
    await waitFor(() => expect(pano.scenes).toHaveLength(1));
    await new Promise(r => setTimeout(r, 20));
    expect(screen.getByText('Cargando 360...')).toBeTruthy();
    act(() => pano.load(pano.scenes[0]));
    await waitFor(() => expect(screen.queryByText('Cargando 360...')).toBeNull());
  });

  it('calls onNodeChange with the initial node', async () => {
    const onNodeChange = vi.fn();
    const tour = { initialNodeId: 'b', nodes: [{ id: 'a', name: 'A', imageUrl: 'a.jpg' }, { id: 'b', name: 'B', imageUrl: 'b.jpg' }] };
    render(<VirtualTour tourData={tour} focusNodeId="a" onNodeChange={onNodeChange} />);
    await waitFor(() => expect(onNodeChange).toHaveBeenCalledWith('a'));
  });

  describe('controlado por el recorrido del proyecto', () => {
    const tour = {
      initialNodeId: 'a',
      nodes: [
        { id: 'a', name: 'Living', imageUrl: 'a.jpg', linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'b' }] },
        { id: 'b', name: 'Cocina', imageUrl: 'b.jpg', linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'a', label: 'Volver al living' }] },
      ],
    };

    it('controlRef moves to another view without remounting the viewer', async () => {
      const onNodeChange = vi.fn();
      const controlRef = { current: null as { goTo: (id: string) => void } | null };
      render(<VirtualTour tourData={tour} hideNodeNav controlRef={controlRef} onNodeChange={onNodeChange} />);
      await waitFor(() => expect(controlRef.current).not.toBeNull());
      act(() => controlRef.current!.goTo('b'));
      await waitFor(() => expect(onNodeChange).toHaveBeenLastCalledWith('b'));
      expect(pano.live).toBe(1);
    });

    it('changing scene waits for the sharp panorama: the current one stays until it arrives', async () => {
      const onNodeChange = vi.fn();
      const controlRef = { current: null as { goTo: (id: string) => void } | null };
      render(<VirtualTour tourData={tour} hideNodeNav controlRef={controlRef} onNodeChange={onNodeChange} />);
      await waitFor(() => expect(controlRef.current).not.toBeNull());
      pano.autoLoad = false;
      act(() => controlRef.current!.goTo('b'));
      await new Promise(r => setTimeout(r, 20));
      expect(pano.scenes[1].shown).toBe(0);
      expect(pano.scenes[1].pins).toBe(1);
      expect(onNodeChange).toHaveBeenLastCalledWith('a');
      act(() => pano.load(pano.scenes[1]));
      await waitFor(() => expect(pano.scenes[1].shown).toBe(1));
      await waitFor(() => expect(onNodeChange).toHaveBeenLastCalledWith('b'));
    });

    it('if it takes a while (2.5 s, not before), it says it is loading; a newer request wins over the pending one', async () => {
      const three = { initialNodeId: 'a', nodes: ['a', 'b', 'c'].map(id => ({ id, name: id, imageUrl: `${id}.jpg` })) };
      const controlRef = { current: null as { goTo: (id: string) => void } | null };
      render(<VirtualTour tourData={three} hideNodeNav controlRef={controlRef} />);
      await waitFor(() => expect(controlRef.current).not.toBeNull());
      pano.autoLoad = false;
      act(() => controlRef.current!.goTo('b'));
      await new Promise(r => setTimeout(r, 400));
      expect(screen.queryByText('Cargando 360...')).toBeNull();
      expect(await screen.findByText('Cargando 360...', {}, { timeout: 3000 })).toBeTruthy();
      act(() => controlRef.current!.goTo('c'));
      await waitFor(() => expect(pano.scenes[1].pins).toBe(0));
      act(() => pano.load(pano.scenes[1]));
      await new Promise(r => setTimeout(r, 20));
      expect(pano.scenes[1].shown).toBe(0);
      act(() => pano.load(pano.scenes[2]));
      await waitFor(() => expect(pano.scenes[2].shown).toBe(1));
      await waitFor(() => expect(screen.queryByText('Cargando 360...')).toBeNull());
    }, 10_000);

    it('tapping an arrow moves the camera right away, before the destination arrives', async () => {
      reduceMotion(false);
      render(<VirtualTour tourData={tour} />);
      await waitFor(() => expect(pano.hotspots).toHaveLength(2));
      await waitFor(() => expect(screen.queryByText('Cargando 360...')).toBeNull());
      pano.autoLoad = false;
      const before = pano.scenes[0].viewSets;
      act(() => pano.hotspots[0].click());
      await new Promise(r => setTimeout(r, 150));
      expect(pano.scenes[0].viewSets).toBeGreaterThan(before);
      expect(pano.scenes[1].shown).toBe(0);
    });

    it('with transitions turned off for the project, an arrow waits for the image and changes plainly (no camera move)', async () => {
      reduceMotion(false);
      const onNodeChange = vi.fn();
      render(<TourTransitionsProvider animated={false}><VirtualTour tourData={tour} onNodeChange={onNodeChange} /></TourTransitionsProvider>);
      await waitFor(() => expect(pano.hotspots).toHaveLength(2));
      await waitFor(() => expect(screen.queryByText('Cargando 360...')).toBeNull());
      pano.autoLoad = false;
      const before = pano.scenes[0].viewSets;
      act(() => pano.hotspots[0].click());
      await new Promise(r => setTimeout(r, 150));
      expect(pano.scenes[0].viewSets).toBe(before);
      expect(pano.scenes[1].shown).toBe(0);
      act(() => pano.load(pano.scenes[1]));
      await waitFor(() => expect(onNodeChange).toHaveBeenLastCalledWith('b'), { timeout: 3000 });
      expect(pano.scenes[0].viewSets).toBe(before);
    });

    it('goTo a view two arrows away changes plainly (no walk through the one in between, no camera move)', async () => {
      reduceMotion(false);
      const line = {
        initialNodeId: 'a',
        nodes: [
          { id: 'a', name: 'A', imageUrl: 'a.jpg', linkHotspots: [{ yaw: 0.5, pitch: 0, targetNodeId: 'b' }] },
          { id: 'b', name: 'B', imageUrl: 'b.jpg', linkHotspots: [{ yaw: 0.7, pitch: 0, targetNodeId: 'c' }] },
          { id: 'c', name: 'C', imageUrl: 'c.jpg' },
        ],
      };
      const onNodeChange = vi.fn();
      const controlRef = { current: null as { goTo: (id: string) => void } | null };
      render(<VirtualTour tourData={line} hideNodeNav controlRef={controlRef} onNodeChange={onNodeChange} />);
      await waitFor(() => expect(controlRef.current).not.toBeNull());
      await waitFor(() => expect(screen.queryByText('Cargando 360...')).toBeNull());
      pano.scenes[1].loaded = true;
      const before = pano.scenes[0].viewSets;
      act(() => controlRef.current!.goTo('c'));
      await waitFor(() => expect(onNodeChange).toHaveBeenLastCalledWith('c'), { timeout: 3000 });
      expect(pano.scenes[1].shown).toBe(0);
      expect(pano.scenes[0].viewSets).toBe(before);
    });

    it('goTo a neighbour view (one arrow away) still flies there', async () => {
      reduceMotion(false);
      const controlRef = { current: null as { goTo: (id: string) => void } | null };
      render(<VirtualTour tourData={tour} hideNodeNav controlRef={controlRef} />);
      await waitFor(() => expect(controlRef.current).not.toBeNull());
      await waitFor(() => expect(screen.queryByText('Cargando 360...')).toBeNull());
      pano.autoLoad = false;
      const before = pano.scenes[0].viewSets;
      act(() => controlRef.current!.goTo('b'));
      await new Promise(r => setTimeout(r, 150));
      expect(pano.scenes[0].viewSets).toBeGreaterThan(before);
    });

    it('asking for the origin while a far view is loading stays on the origin', async () => {
      reduceMotion(false);
      const line = {
        initialNodeId: 'a',
        nodes: [
          { id: 'a', name: 'A', imageUrl: 'a.jpg', linkHotspots: [{ yaw: 0.5, pitch: 0, targetNodeId: 'b' }] },
          { id: 'b', name: 'B', imageUrl: 'b.jpg', linkHotspots: [{ yaw: 0.7, pitch: 0, targetNodeId: 'c' }] },
          { id: 'c', name: 'C', imageUrl: 'c.jpg' },
        ],
      };
      const onNodeChange = vi.fn();
      const controlRef = { current: null as { goTo: (id: string) => void } | null };
      render(<VirtualTour tourData={line} hideNodeNav controlRef={controlRef} onNodeChange={onNodeChange} />);
      await waitFor(() => expect(controlRef.current).not.toBeNull());
      await waitFor(() => expect(screen.queryByText('Cargando 360...')).toBeNull());
      pano.autoLoad = false;
      act(() => controlRef.current!.goTo('c'));
      await new Promise(r => setTimeout(r, 100));
      act(() => controlRef.current!.goTo('a'));
      await new Promise(r => setTimeout(r, 100));
      act(() => pano.load(pano.scenes[2]));
      await new Promise(r => setTimeout(r, 1500));
      expect(pano.scenes[2].shown).toBe(0);
      expect(pano.current).toBe(pano.scenes[0]);
      expect(onNodeChange).toHaveBeenLastCalledWith('a');
    }, 10_000);

    it('asking again for the view it is already heading to does not restart or cancel the move', async () => {
      reduceMotion(false);
      const onNodeChange = vi.fn();
      const controlRef = { current: null as { goTo: (id: string) => void } | null };
      render(<VirtualTour tourData={tour} hideNodeNav controlRef={controlRef} onNodeChange={onNodeChange} />);
      await waitFor(() => expect(controlRef.current).not.toBeNull());
      await waitFor(() => expect(screen.queryByText('Cargando 360...')).toBeNull());
      pano.autoLoad = false;
      act(() => controlRef.current!.goTo('b'));
      await new Promise(r => setTimeout(r, 100));
      const pins = pano.scenes[1].pins;
      act(() => controlRef.current!.goTo('b'));
      await new Promise(r => setTimeout(r, 50));
      expect(pano.scenes[1].pins).toBe(pins);
      act(() => pano.load(pano.scenes[1]));
      await waitFor(() => expect(onNodeChange).toHaveBeenLastCalledWith('b'), { timeout: 3000 });
    }, 10_000);

    it('hands its preload plan to the page queue, and leaves it when unmounted', async () => {
      const setPlan = vi.spyOn(preloadQueue, 'setPlan');
      const remove = vi.spyOn(preloadQueue, 'remove');
      const { unmount } = render(<VirtualTour tourData={tour} />);
      await waitFor(() => expect(setPlan).toHaveBeenCalled());
      const [owner, items] = setPlan.mock.calls.at(-1)!;
      expect(items).toEqual(preloadPlan(tour, 'a', ['a', 'b'], { saveData: false }));
      unmount();
      expect(remove).toHaveBeenCalledWith(owner);
      await new Promise(r => setTimeout(r, 20));
      expect(pano.live).toBe(0);
    });

    it('pill hotspots show the destination (or the label the admin wrote)', async () => {
      render(<VirtualTour tourData={tour} hotspotStyle="pill" />);
      await waitFor(() => expect(pano.hotspots).toHaveLength(2));
      expect(pano.hotspots.every(h => h.classList.contains('link-hotspot--pill'))).toBe(true);
      expect(pano.hotspots.map(h => h.querySelector('.hotspot-label')?.textContent)).toEqual(['Cocina', 'Volver al living']);
    });

    it('a pill to a view that only has a file name (Panorama5) goes with the arrow alone', async () => {
      const files = {
        initialNodeId: 'a',
        nodes: [
          { id: 'a', name: 'Living', imageUrl: 'a.jpg', linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'b' }] },
          { id: 'b', name: 'Panorama5', imageUrl: 'b.jpg' },
        ],
      };
      render(<VirtualTour tourData={files} hotspotStyle="pill" />);
      await waitFor(() => expect(pano.hotspots).toHaveLength(1));
      expect(pano.hotspots[0].querySelector('.hotspot-label')).toBeNull();
      expect(pano.hotspots[0].textContent).not.toContain('Panorama');
    });

    it('classic hotspots stay as they were (label only when the admin wrote one)', async () => {
      render(<VirtualTour tourData={tour} hotspotStyle="classic" />);
      await waitFor(() => expect(pano.hotspots).toHaveLength(2));
      expect(pano.hotspots[0].classList.contains('link-hotspot--pill')).toBe(false);
      expect(pano.hotspots[0].querySelector('.hotspot-label')).toBeNull();
    });

    it('chromeBottom lifts the sun indicator above the host bar', async () => {
      render(<VirtualTour imageUrl="https://a.com/p.jpg" orientationDegrees={0} sunAzimuths={{ sunriseAzimuth: 90, sunsetAzimuth: 270 }} chromeBottom={120} />);
      const sunrise = await screen.findByTitle('Sale el sol');
      expect((sunrise.closest('[data-sun]') as HTMLElement).style.bottom).toBe('132px');
    });
  });

  describe('flechas en la fila de ambientes (sin minimapa)', () => {
    const three = { initialNodeId: 'a', nodes: ['a', 'b', 'c'].map(id => ({ id, name: id.toUpperCase(), imageUrl: `${id}.jpg` })) };
    const current = () => screen.getAllByRole('button').find(b => b.getAttribute('aria-current') === 'true')?.textContent;

    it('‹ › step through the scenes in order and wrap around', async () => {
      render(<VirtualTour tourData={three} />);
      // Cada cambio entra cuando la panorámica está lista (acá, enseguida).
      fireEvent.click(await screen.findByRole('button', { name: 'Siguiente: B' }));
      await waitFor(() => expect(current()).toBe('B'));
      fireEvent.click(screen.getByRole('button', { name: 'Siguiente: C' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Siguiente: A' }));
      await waitFor(() => expect(current()).toBe('A'));
      fireEvent.click(screen.getByRole('button', { name: 'Anterior: C' }));
      await waitFor(() => expect(current()).toBe('C'));
    });
  });
});

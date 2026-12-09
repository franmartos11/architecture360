import { describe, expect, it, vi } from 'vitest';
import type { Scene } from 'marzipano';
import { whenSceneReady } from './scene-ready';

function fakeScene({ loaded = false, loadOnPin = false } = {}) {
  const state = { loaded, pins: 0, listeners: { textureLoad: [] as Array<() => void>, textureError: [] as Array<() => void> } };
  const emit = (ev: 'textureLoad' | 'textureError') => state.listeners[ev].slice().forEach(l => l());
  const layer = {
    pinFirstLevel() { state.pins += 1; if (loadOnPin) { state.loaded = true; emit('textureLoad'); } },
    unpinFirstLevel() { if (!state.pins) throw new Error('no fijada'); state.pins -= 1; },
    geometry: () => ({ levelList: [{}], levelTiles: () => [{}] }),
    textureStore: () => ({
      query: () => ({ hasTexture: state.loaded }),
      addEventListener(ev: 'textureLoad' | 'textureError', l: () => void) { state.listeners[ev].push(l); },
      removeEventListener(ev: 'textureLoad' | 'textureError', l: () => void) { state.listeners[ev] = state.listeners[ev].filter(x => x !== l); },
    }),
  };
  const scene = { layer: () => layer } as unknown as Scene;
  return { scene, state, emit, finishLoad: () => { state.loaded = true; emit('textureLoad'); } };
}

const settled = async (p: Promise<void>) => {
  let done = false;
  void p.then(() => { done = true; });
  await Promise.resolve();
  await Promise.resolve();
  return done;
};

describe('whenSceneReady', () => {
  it('already loaded: ready right away and nothing is pinned', async () => {
    const f = fakeScene({ loaded: true });
    const r = whenSceneReady(f.scene);
    expect(await settled(r.ready)).toBe(true);
    expect(f.state.pins).toBe(0);
    r.release();
  });

  it('pins the panorama so it loads, and is ready only when the texture is', async () => {
    const f = fakeScene();
    const r = whenSceneReady(f.scene);
    expect(f.state.pins).toBe(1);
    expect(await settled(r.ready)).toBe(false);
    f.finishLoad();
    expect(await settled(r.ready)).toBe(true);
    r.release();
    expect(f.state.pins).toBe(0);
    expect(f.state.listeners.textureLoad).toHaveLength(0);
  });

  it('a cached image that loads while pinning still counts', async () => {
    const f = fakeScene({ loadOnPin: true });
    expect(await settled(whenSceneReady(f.scene).ready)).toBe(true);
  });

  it('an error or the timeout also lets it go: never stuck', async () => {
    const e = fakeScene();
    const re = whenSceneReady(e.scene);
    e.emit('textureError');
    expect(await settled(re.ready)).toBe(true);

    vi.useFakeTimers();
    const t = fakeScene();
    const rt = whenSceneReady(t.scene, 1000);
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    expect(await settled(rt.ready)).toBe(true);
  });

  it('release twice, or after the viewer is gone, does not throw', () => {
    const f = fakeScene();
    const r = whenSceneReady(f.scene);
    r.release();
    expect(() => r.release()).not.toThrow();
  });
});

import { describe, it, expect } from 'vitest';
import { preloadPlan, proximityOrder, createPreloadQueue, type PreloadItem } from './preload-queue';
import type { TourData } from '@/types';

// c1: a → b → c, más d suelta (sin flecha que llegue). c2: x → y.
const tour: TourData = {
  initialNodeId: 'c1::a',
  nodes: [
    { id: 'c1::a', name: 'a', imageUrl: 'a.jpg', previewUrl: 'a-p.jpg', linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'c1::b' }] },
    { id: 'c1::b', name: 'b', imageUrl: 'b.jpg', previewUrl: 'b-p.jpg', linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'c1::c' }] },
    { id: 'c1::c', name: 'c', imageUrl: 'c.jpg', previewUrl: 'c-p.jpg' },
    { id: 'c1::d', name: 'd', imageUrl: 'd.jpg' },
    { id: 'c2::x', name: 'x', imageUrl: 'x.jpg', previewUrl: 'x-p.jpg', linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'c2::y' }] },
    { id: 'c2::y', name: 'y', imageUrl: 'y.jpg', previewUrl: 'y-p.jpg' },
  ],
};
const steps = ['c1::a', 'c1::b', 'c1::c', 'c1::d', 'c2::x', 'c2::y'];

describe('proximityOrder', () => {
  it('su capítulo primero por flechas, después lo que no se alcanza, después los otros capítulos en orden', () => {
    expect(proximityOrder(tour, 'c1::a', steps)).toEqual(['c1::b', 'c1::c', 'c1::d', 'c2::x', 'c2::y']);
  });
  it('desde el medio: otros capítulos hacia adelante y después los de atrás', () => {
    const three = { ...tour, nodes: [...tour.nodes, { id: 'c0::z', name: 'z', imageUrl: 'z.jpg' }] };
    expect(proximityOrder(three, 'c2::x', ['c0::z', ...steps])).toEqual(['c2::y', 'c0::z', 'c1::a', 'c1::b', 'c1::c', 'c1::d']);
  });
});

describe('preloadPlan', () => {
  it('vecinas completas, después livianas, después completas por cercanía; sin repetir', () => {
    const plan = preloadPlan(tour, 'c1::a', steps, { saveData: false });
    expect(plan).toEqual<PreloadItem[]>([
      { url: 'b.jpg', kind: 'full' },
      { url: 'b-p.jpg', kind: 'preview' },
      { url: 'c-p.jpg', kind: 'preview' },
      { url: 'x-p.jpg', kind: 'preview' },
      { url: 'y-p.jpg', kind: 'preview' },
      { url: 'c.jpg', kind: 'full' },
      { url: 'd.jpg', kind: 'full' },
      { url: 'x.jpg', kind: 'full' },
      { url: 'y.jpg', kind: 'full' },
    ]);
  });
  it('con ahorro de datos, sin el tramo 3', () => {
    const plan = preloadPlan(tour, 'c1::a', steps, { saveData: true });
    expect(plan.filter(i => i.kind === 'full').map(i => i.url)).toEqual(['b.jpg']);
  });
  it('el tramo 3 saltea las completas sin comprimir (PNG): hasta la migración pesan ~11 MB cada una', () => {
    const png = { ...tour, nodes: tour.nodes.map(n => (n.id === 'c1::c' || n.id === 'c1::b' ? { ...n, imageUrl: n.imageUrl.replace('.jpg', '.PNG') + '?v=1' } : n)) };
    const plan = preloadPlan(png, 'c1::a', steps, { saveData: false });
    const fulls = plan.filter(i => i.kind === 'full').map(i => i.url);
    expect(fulls).toContain('b.PNG?v=1'); // vecina: se precarga igual
    expect(fulls).not.toContain('c.PNG?v=1');
    expect(fulls).toContain('d.jpg');
  });
  it('la siguiente en el orden de pasos entra como vecina aunque sea de otro capítulo', () => {
    const plan = preloadPlan(tour, 'c1::d', steps, { saveData: false });
    expect(plan[0]).toEqual({ url: 'x.jpg', kind: 'full' });
  });
});

function deferredLoader() {
  const calls: string[] = [];
  const pending = new Map<string, () => void>();
  const load = (url: string) => new Promise<void>(resolve => { calls.push(url); pending.set(url, resolve); });
  const finish = async (url: string) => { pending.get(url)!(); pending.delete(url); await Promise.resolve(); await Promise.resolve(); };
  return { calls, pending, load, finish };
}
const items = (...urls: string[]): PreloadItem[] => urls.map(url => ({ url, kind: 'full' }));

describe('createPreloadQueue', () => {
  it('de a una descarga por vez, en orden', async () => {
    const l = deferredLoader();
    const q = createPreloadQueue(l.load);
    q.setPlan('v1', items('1', '2', '3'));
    expect(l.calls).toEqual(['1']);
    await l.finish('1');
    expect(l.calls).toEqual(['1', '2']);
    expect(q.isLoaded('1')).toBe(true);
    expect(q.isLoaded('2')).toBe(false);
  });
  it('pause frena la siguiente y resume sigue', async () => {
    const l = deferredLoader();
    const q = createPreloadQueue(l.load);
    q.setPlan('v1', items('1', '2'));
    q.pause();
    await l.finish('1');
    expect(l.calls).toEqual(['1']);
    q.resume();
    expect(l.calls).toEqual(['1', '2']);
  });
  it('el plan de otro visor reemplaza el orden; lo ya bajado no se repite', async () => {
    const l = deferredLoader();
    const q = createPreloadQueue(l.load);
    q.setPlan('v1', items('1', '2'));
    await l.finish('1');
    q.setPlan('v2', items('1', '9'));
    await l.finish('2'); // la que estaba en vuelo termina
    expect(l.calls).toEqual(['1', '2', '9']);
  });
  it('remove del visor activo la frena', async () => {
    const l = deferredLoader();
    const q = createPreloadQueue(l.load);
    q.setPlan('v1', items('1', '2'));
    q.remove('v1');
    await l.finish('1');
    expect(l.calls).toEqual(['1']);
  });
  it('remove de otro visor no toca al activo', async () => {
    const l = deferredLoader();
    const q = createPreloadQueue(l.load);
    q.setPlan('v1', items('1', '2'));
    q.remove('v2');
    await l.finish('1');
    expect(l.calls).toEqual(['1', '2']);
  });
  it('una que falló no se reintenta en la sesión', async () => {
    const calls: string[] = [];
    const q = createPreloadQueue(url => { calls.push(url); return Promise.reject(new Error('404')); });
    q.setPlan('v1', items('1'));
    await new Promise(r => setTimeout(r, 0));
    q.setPlan('v1', items('1', '2'));
    await new Promise(r => setTimeout(r, 0));
    expect(calls).toEqual(['1', '2']);
    expect(q.isLoaded('1')).toBe(false);
  });
});

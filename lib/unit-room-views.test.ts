import { describe, it, expect } from 'vitest';
import type { Room, TourData, TourNode } from '@/types';
import { attachViewToRoom, detachViewFromRoom, deleteTourNode, incomingLinkCount, replaceViewImage, addLooseNode, withImage, roomTourNode } from './unit-room-views';
import { looseTourNodes, BASE_LEVEL } from './tour-minimap';
import { rememberPreview } from './panorama-preview';

const node = (id: string, extra: Partial<TourNode> = {}): TourNode => ({ id, name: id, imageUrl: `${id}.jpg`, ...extra });
const cocina: Room = { id: 'cocina', name: 'Cocina', polygon: [] };
const find = (t: TourData, id: string) => t.nodes.find(n => n.id === id)!;

describe('attachViewToRoom', () => {
  it('la primera 360° de un ambiente queda como principal', () => {
    const { tour, rooms } = attachViewToRoom(null, [cocina], 'cocina', BASE_LEVEL, { url: 'a.jpg' });
    expect(rooms[0].tourNodeId).toBe('cocina');
    expect(find(tour, 'cocina')).toMatchObject({ name: 'Cocina', imageUrl: 'a.jpg' });
    expect(find(tour, 'cocina').roomId).toBeUndefined();
    expect(tour.initialNodeId).toBe('cocina');
  });

  it('con principal, entra como extra y no la pisa', () => {
    const t: TourData = { initialNodeId: 'cocina', nodes: [node('cocina', { imageUrl: 'old.jpg' })] };
    const { tour } = attachViewToRoom(t, [{ ...cocina, tourNodeId: 'cocina' }], 'cocina', BASE_LEVEL, { url: 'b.jpg' });
    expect(find(tour, 'cocina-v2')).toMatchObject({ roomId: 'cocina', roomLevel: 'base', viewLabel: 'Vista 2', name: 'Cocina · Vista 2', imageUrl: 'b.jpg' });
    expect(find(tour, 'cocina').imageUrl).toBe('old.jpg');
  });

  it('id único aunque haya una suelta con el mismo id', () => {
    const t: TourData = { initialNodeId: 'cocina', nodes: [node('cocina', { imageUrl: 'suelta.jpg' })] };
    const { tour, rooms } = attachViewToRoom(t, [cocina], 'cocina', BASE_LEVEL, { url: 'c.jpg' });
    expect(rooms[0].tourNodeId).toBe('cocina-2');
    expect(find(tour, 'cocina').imageUrl).toBe('suelta.jpg');
    expect(find(tour, 'cocina-2').imageUrl).toBe('c.jpg');
  });

  it('un tourNodeId a un nodo que ya no existe se reemplaza por una principal nueva', () => {
    const { rooms, tour } = attachViewToRoom({ initialNodeId: '', nodes: [] }, [{ ...cocina, tourNodeId: 'gone' }], 'cocina', BASE_LEVEL, { url: 'd.jpg' });
    expect(rooms[0].tourNodeId).toBe('cocina');
    expect(find(tour, 'cocina').roomId).toBeUndefined();
  });

  it('asignar un nodo suelto en planta alta guarda roomLevel de esa planta', () => {
    const hab: Room = { id: 'hab', name: 'Hab', polygon: [], tourNodeId: 'h1' };
    const t: TourData = { initialNodeId: 'h1', nodes: [node('h1'), node('z')] };
    const { tour } = attachViewToRoom(t, [hab], 'hab', 'pa', { nodeId: 'z' });
    expect(find(tour, 'z')).toMatchObject({ roomId: 'hab', roomLevel: 'pa' });
  });

  it('una extra que llega con nombre automático de otro ambiente toma el número que le toca', () => {
    const t: TourData = { initialNodeId: 'p', nodes: [node('p'), node('x', { viewLabel: 'Vista 3', name: 'Living · Vista 3' })] };
    const { tour } = attachViewToRoom(t, [{ ...cocina, tourNodeId: 'p' }], 'cocina', BASE_LEVEL, { nodeId: 'x' });
    expect(find(tour, 'x')).toMatchObject({ viewLabel: 'Vista 2', name: 'Cocina · Vista 2' });
  });

  it('una extra con nombre propio lo conserva al asignarse', () => {
    const t: TourData = { initialNodeId: 'p', nodes: [node('p'), node('x', { viewLabel: 'Sillón' })] };
    const { tour } = attachViewToRoom(t, [{ ...cocina, tourNodeId: 'p' }], 'cocina', BASE_LEVEL, { nodeId: 'x' });
    expect(find(tour, 'x')).toMatchObject({ viewLabel: 'Sillón', name: 'Cocina · Sillón' });
  });

  it('como principal, una vista con nombre automático lo pierde', () => {
    const t: TourData = { initialNodeId: 'x', nodes: [node('x', { viewLabel: 'Vista 2', roomId: 'living', roomLevel: 'base' })] };
    const { tour } = attachViewToRoom(t, [cocina], 'cocina', BASE_LEVEL, { nodeId: 'x' });
    expect(find(tour, 'x').viewLabel).toBeUndefined();
    expect(find(tour, 'x').name).toBe('Cocina');
  });

  it('asignar un nodo suelto conserva su ubicación y flechas', () => {
    const z = node('z', { planPoint: { x: 10, y: 20, heading: 90 }, linkHotspots: [{ yaw: 1, pitch: 0, targetNodeId: 'q' }] });
    const t: TourData = { initialNodeId: 'z', nodes: [z, node('q')] };
    const { tour, rooms } = attachViewToRoom(t, [cocina], 'cocina', BASE_LEVEL, { nodeId: 'z' });
    expect(rooms[0].tourNodeId).toBe('z');
    expect(find(tour, 'z').planPoint).toEqual({ x: 10, y: 20, heading: 90 });
    expect(find(tour, 'z').linkHotspots).toHaveLength(1);
    expect(find(tour, 'z').imageUrl).toBe('z.jpg');
  });
});

describe('detachViewFromRoom', () => {
  const room: Room = { ...cocina, tourNodeId: 'p' };
  const t: TourData = {
    initialNodeId: 'p',
    nodes: [node('p'), node('e1', { roomId: 'cocina', roomLevel: 'base', viewLabel: 'Sillón' }), node('e2', { roomId: 'cocina', roomLevel: 'base' })],
  };

  it('quitar la principal promueve la primera extra', () => {
    const { tour, rooms } = detachViewFromRoom(t, [room], 'cocina', BASE_LEVEL, 'p');
    expect(rooms[0].tourNodeId).toBe('e1');
    expect(find(tour, 'e1').roomId).toBeUndefined();
    expect(find(tour, 'e1').roomLevel).toBeUndefined();
    expect(find(tour, 'e1').name).toBe('Cocina');
    expect(find(tour, 'e1').viewLabel).toBe('Sillón');
    expect(find(tour, 'p')).toBeDefined();
    expect(find(tour, 'p').roomId).toBeUndefined();
  });

  it('al promover una extra con nombre automático ("Vista 2") pierde ese nombre', () => {
    const auto: TourData = { initialNodeId: 'p', nodes: [node('p'), node('e1', { roomId: 'cocina', roomLevel: 'base', viewLabel: 'Vista 2' })] };
    const { tour } = detachViewFromRoom(auto, [room], 'cocina', BASE_LEVEL, 'p');
    expect(find(tour, 'e1').viewLabel).toBeUndefined();
  });

  it('quitar la única vista deja el ambiente sin 360° y el nodo suelto', () => {
    const solo: TourData = { initialNodeId: 'p', nodes: [node('p')] };
    const { tour, rooms } = detachViewFromRoom(solo, [room], 'cocina', BASE_LEVEL, 'p');
    expect(rooms[0].tourNodeId).toBeUndefined();
    expect(looseTourNodes(tour, [{ key: BASE_LEVEL, rooms }]).map(n => n.id)).toEqual(['p']);
  });

  it('quitar una extra la deja suelta y la principal sigue', () => {
    const { tour, rooms } = detachViewFromRoom(t, [room], 'cocina', BASE_LEVEL, 'e2');
    expect(rooms[0].tourNodeId).toBe('p');
    expect(find(tour, 'e2').roomId).toBeUndefined();
  });

  it('quitar la escena inicial no cambia initialNodeId', () => {
    const { tour } = detachViewFromRoom(t, [room], 'cocina', BASE_LEVEL, 'p');
    expect(tour.initialNodeId).toBe('p');
  });
});

describe('deleteTourNode', () => {
  const t: TourData = {
    initialNodeId: 'a',
    nodes: [node('a'), node('b', { linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'a' }, { yaw: 1, pitch: 0, targetNodeId: 'c' }] }), node('c')],
  };

  it('saca las flechas que apuntaban a la escena borrada', () => {
    expect(incomingLinkCount(t, 'a')).toBe(1);
    const next = deleteTourNode(t, 'a')!;
    expect(incomingLinkCount(next, 'a')).toBe(0);
    expect(find(next, 'b').linkHotspots).toEqual([{ yaw: 1, pitch: 0, targetNodeId: 'c' }]);
  });

  it('si era la inicial, la inicial pasa a la primera que queda', () => {
    expect(deleteTourNode(t, 'a')!.initialNodeId).toBe('b');
  });

  it('borrar la última devuelve null', () => {
    expect(deleteTourNode({ initialNodeId: 'a', nodes: [node('a')] }, 'a')).toBeNull();
  });
});

describe('replaceViewImage', () => {
  it('cambia solo la imagen de esa vista', () => {
    const t: TourData = { initialNodeId: 'a', nodes: [node('a', { planPoint: { x: 1, y: 2 } }), node('b')] };
    const next = replaceViewImage(t, 'a', 'nueva.jpg');
    expect(find(next, 'a')).toMatchObject({ imageUrl: 'nueva.jpg', planPoint: { x: 1, y: 2 } });
    expect(find(next, 'b').imageUrl).toBe('b.jpg');
  });
});

describe('addLooseNode', () => {
  it('agrega panorámicas sueltas con id único', () => {
    const t = addLooseNode(addLooseNode(null, 'a.jpg'), 'b.jpg');
    expect(t.nodes.map(n => n.id)).toEqual(['suelta', 'suelta-2']);
    expect(t.nodes.map(n => n.name)).toEqual(['Panorámica', 'Panorámica 2']);
    expect(addLooseNode(t, 'c.jpg').nodes[2].name).toBe('Panorámica 3');
    expect(t.initialNodeId).toBe('suelta');
    expect(looseTourNodes(t, [{ key: BASE_LEVEL, rooms: [] }])).toHaveLength(2);
  });
});

describe('versión liviana de las panorámicas (previewUrl)', () => {
  it('attachViewToRoom and addLooseNode set previewUrl from previewFor; replace drops a stale previewUrl when the new url has no preview', () => {
    rememberPreview('https://s/full-a.jpg', 'https://s/full-a-preview.jpg');
    rememberPreview('https://s/full-b.jpg', 'https://s/full-b-preview.jpg');

    const { tour } = attachViewToRoom(null, [cocina], 'cocina', BASE_LEVEL, { url: 'https://s/full-a.jpg' });
    expect(find(tour, 'cocina').previewUrl).toBe('https://s/full-a-preview.jpg');

    const loose = addLooseNode(null, 'https://s/full-b.jpg');
    expect(loose.nodes[0].previewUrl).toBe('https://s/full-b-preview.jpg');

    const sinPreview = addLooseNode(null, 'https://s/escrita-a-mano.jpg');
    expect(sinPreview.nodes[0]).not.toHaveProperty('previewUrl');

    const replaced = replaceViewImage(tour, 'cocina', 'https://s/escrita-a-mano.jpg');
    expect(find(replaced, 'cocina').imageUrl).toBe('https://s/escrita-a-mano.jpg');
    expect(find(replaced, 'cocina').previewUrl).toBeUndefined();

    const replacedWithPreview = replaceViewImage(replaced, 'cocina', 'https://s/full-b.jpg');
    expect(find(replacedWithPreview, 'cocina').previewUrl).toBe('https://s/full-b-preview.jpg');
  });
});

describe('withImage / roomTourNode (guardado del flujo guiado)', () => {
  const prev: TourNode = { id: 'node-a', name: 'Cocina', imageUrl: 'https://s/old.jpg', previewUrl: 'https://s/old-preview.jpg', linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'x' }] };

  it('withImage with the same url keeps the existing previewUrl (backfilled, not in memory)', () => {
    expect(withImage(prev, 'https://s/old.jpg').previewUrl).toBe('https://s/old-preview.jpg');
  });

  it('roomTourNode: changed panorama drops the old preview and keeps the rest of the node', () => {
    const n = roomTourNode(prev, 'node-a', 'Cocina', 'https://s/new.jpg');
    expect(n.imageUrl).toBe('https://s/new.jpg');
    expect(n).not.toHaveProperty('previewUrl');
    expect(n.linkHotspots).toEqual(prev.linkHotspots);
  });

  it('roomTourNode: new node takes the preview of a fresh upload; unchanged node keeps its preview and gets the new name', () => {
    rememberPreview('https://s/fresh.jpg', 'https://s/fresh-preview.jpg');
    expect(roomTourNode(undefined, 'node-b', 'Baño', 'https://s/fresh.jpg')).toEqual({ id: 'node-b', name: 'Baño', imageUrl: 'https://s/fresh.jpg', previewUrl: 'https://s/fresh-preview.jpg' });
    const same = roomTourNode(prev, 'node-a', 'Cocina grande', 'https://s/old.jpg');
    expect(same.name).toBe('Cocina grande');
    expect(same.previewUrl).toBe('https://s/old-preview.jpg');
  });
});

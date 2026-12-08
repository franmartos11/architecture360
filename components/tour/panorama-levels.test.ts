import { describe, it, expect } from 'vitest';
import { panoramaLevels, neighborImageUrls } from './panorama-levels';
import type { TourData } from '@/types';

describe('panoramaLevels', () => {
  it('with a preview: two levels, preview first and pinned', () => {
    const l = panoramaLevels({ imageUrl: 'full.jpg', previewUrl: 'small.jpg' });
    // La liviana es solo respaldo: Marzipano nunca la elige como nivel a
    // mostrar (si no, en visores bajos a dpr 1 la completa no se pide nunca).
    expect(l.levels).toEqual([{ width: 1024, fallbackOnly: true }, { width: 4096 }]);
    expect(l.urlFor(0)).toBe('small.jpg');
    expect(l.urlFor(1)).toBe('full.jpg');
    expect(l.pin).toBe(true);
  });

  it('without a preview: one level, not pinned', () => {
    const l = panoramaLevels({ imageUrl: 'full.jpg' });
    expect(l.levels).toEqual([{ width: 4096 }]);
    expect(l.urlFor(0)).toBe('full.jpg');
    expect(l.pin).toBe(false);
  });
});

describe('neighborImageUrls', () => {
  const tour: TourData = {
    initialNodeId: 'a',
    nodes: [
      { id: 'a', name: 'A', imageUrl: 'a.jpg', linkHotspots: [
        { yaw: 0, pitch: 0, targetNodeId: 'c' },
        { yaw: 1, pitch: 0, targetNodeId: 'gone' },
        { yaw: 2, pitch: 0, targetNodeId: 'c' },
        { yaw: 3, pitch: 0, targetNodeId: 'a' },
      ] },
      { id: 'b', name: 'B', imageUrl: 'b.jpg' },
      { id: 'c', name: 'C', imageUrl: 'c.jpg', linkHotspots: [
        { yaw: 0, pitch: 0, targetNodeId: 'a' },
        { yaw: 0, pitch: 0, targetNodeId: 'b' },
        { yaw: 0, pitch: 0, targetNodeId: 'd' },
        { yaw: 0, pitch: 0, targetNodeId: 'e' },
      ] },
      { id: 'd', name: 'D', imageUrl: 'd.jpg' },
      { id: 'e', name: 'E', imageUrl: 'e.jpg' },
    ],
  };

  it('hotspot targets first, then next in order, deduped and without the current node', () => {
    expect(neighborImageUrls(tour, 'a', ['a', 'b', 'c'])).toEqual(['c.jpg', 'b.jpg']);
  });

  it('skips missing targets and caps at max (3 by default)', () => {
    expect(neighborImageUrls(tour, 'c', ['a', 'b', 'c', 'd', 'e'])).toEqual(['a.jpg', 'b.jpg', 'd.jpg']);
    expect(neighborImageUrls(tour, 'c', undefined, 1)).toEqual(['a.jpg']);
  });

  it('without hotspots uses the next in order; last in order gives nothing', () => {
    expect(neighborImageUrls(tour, 'd', ['a', 'b', 'c', 'd', 'e'])).toEqual(['e.jpg']);
    expect(neighborImageUrls(tour, 'e', ['a', 'b', 'c', 'd', 'e'])).toEqual([]);
    expect(neighborImageUrls(tour, 'zzz', ['a'])).toEqual([]);
  });
});

import { describe, it, expect } from 'vitest';
import { migrationAction, migratedPathFor, isMigratedPath, rewriteTour, rewriteUrl, isReferenced } from './panorama-compress';
import type { TourData } from '@/types';

const yearly = 'max-age=31536000';

describe('migrationAction', () => {
  it('PNG → reencode', () => {
    expect(migrationAction({ contentType: 'image/png', bytes: 12e6, cacheControl: yearly }, 0.66e6)).toBe('reencode');
  });
  it('JPEG que achica a ≤ 70 % → reencode', () => {
    expect(migrationAction({ contentType: 'image/jpeg', bytes: 1e6, cacheControl: 'no-cache' }, 0.7e6)).toBe('reencode');
  });
  it('JPEG que no achica pero sin caché de un año → copy', () => {
    expect(migrationAction({ contentType: 'image/jpeg', bytes: 1e6, cacheControl: 'no-cache' }, 0.9e6)).toBe('copy');
  });
  it('JPEG que no achica, ya con caché → skip', () => {
    expect(migrationAction({ contentType: 'image/jpeg', bytes: 1e6, cacheControl: yearly }, 0.9e6)).toBe('skip');
  });
  it('en la prueba (null) una JPEG "probaría" re-encodear', () => {
    expect(migrationAction({ contentType: 'image/jpeg', bytes: 1e6, cacheControl: yearly }, null)).toBe('reencode');
  });
  it('cache-control nulo cuenta como sin caché', () => {
    expect(migrationAction({ contentType: 'image/jpeg', bytes: 1e6, cacheControl: null }, 0.9e6)).toBe('copy');
  });
});

describe('migratedPathFor / isMigratedPath', () => {
  it('tours/a.png → tours/a-opt.jpg, y esa cuenta como migrada', () => {
    expect(migratedPathFor('tours/a.png')).toBe('tours/a-opt.jpg');
    expect(isMigratedPath('tours/a-opt.jpg')).toBe(true);
    expect(isMigratedPath('tours/a.png')).toBe(false);
  });
  it('sin extensión', () => expect(migratedPathFor('tours/a')).toBe('tours/a-opt.jpg'));
});

const tour = (): TourData => ({
  initialNodeId: 'a',
  nodes: [
    { id: 'a', name: 'A', imageUrl: 'https://x/tours/a.png' },
    { id: 'b', name: 'B', imageUrl: 'https://x/tours/a.png', previewUrl: 'https://x/tours/ya-estaba.jpg' },
    { id: 'c', name: 'C', imageUrl: 'https://x/tours/c.jpg' },
  ],
});
const urlMap = { 'https://x/tours/a.png': 'https://x/tours/a-opt.jpg' };
const previews = { 'https://x/tours/a-opt.jpg': 'https://x/tours/a-opt-preview.jpg' };

describe('rewriteTour', () => {
  it('cambia imageUrl en todos los nodos que la usan (misma URL en dos nodos)', () => {
    const next = rewriteTour(tour(), urlMap, {});
    expect(next.nodes.map(n => n.imageUrl)).toEqual(['https://x/tours/a-opt.jpg', 'https://x/tours/a-opt.jpg', 'https://x/tours/c.jpg']);
  });
  it('completa la liviana que falta y nunca pisa la que está', () => {
    const next = rewriteTour(tour(), urlMap, previews);
    expect(next.nodes[0].previewUrl).toBe('https://x/tours/a-opt-preview.jpg');
    expect(next.nodes[1].previewUrl).toBe('https://x/tours/ya-estaba.jpg');
    expect(next.nodes[2].previewUrl).toBeUndefined();
  });
  it('es idempotente', () => {
    const once = rewriteTour(tour(), urlMap, previews);
    expect(rewriteTour(once, urlMap, previews)).toEqual(once);
  });
});

describe('rewriteUrl', () => {
  it('cambia la que está en el mapa y deja el resto', () => {
    expect(rewriteUrl('https://x/tours/a.png', urlMap)).toBe('https://x/tours/a-opt.jpg');
    expect(rewriteUrl('https://x/otra.jpg', urlMap)).toBe('https://x/otra.jpg');
    expect(rewriteUrl(null, urlMap)).toBeNull();
  });
});

describe('isReferenced', () => {
  it('encuentra la URL dentro de cualquier JSON de una fila', () => {
    expect(isReferenced('https://x/tours/a.png', [JSON.stringify({ gallery_images: ['https://x/tours/a.png'] })])).toBe(true);
    expect(isReferenced('https://x/tours/a.png', [JSON.stringify({ tour_data: { nodes: [] } })])).toBe(false);
  });
  it('también con caracteres que JSON escapa', () => {
    const url = 'https://x/tours/a"b.png';
    expect(isReferenced(url, [JSON.stringify({ view_panorama: url })])).toBe(true);
  });
});

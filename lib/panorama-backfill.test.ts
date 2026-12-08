import { describe, it, expect } from 'vitest';
import { nodesMissingPreview, fillPreviews, previewPathFor, storagePathFromPublicUrl, fetchAllPages } from './panorama-backfill';
import type { TourData } from '@/types';

const tour: TourData = {
  initialNodeId: 'a',
  nodes: [
    { id: 'a', name: 'A', imageUrl: 'https://s/a.jpg' },
    { id: 'b', name: 'B', imageUrl: 'https://s/b.jpg', previewUrl: 'https://s/b-preview-a-mano.jpg' },
    { id: 'c', name: 'C', imageUrl: 'https://s/c.jpg', note: 'nota' },
  ],
};

describe('nodesMissingPreview', () => {
  it('skips nodes with previewUrl and null tours', () => {
    expect(nodesMissingPreview(tour).map(n => n.id)).toEqual(['a', 'c']);
    expect(nodesMissingPreview(null)).toEqual([]);
    expect(nodesMissingPreview(undefined)).toEqual([]);
    expect(nodesMissingPreview({ initialNodeId: '', nodes: [] })).toEqual([]);
  });
});

describe('fillPreviews', () => {
  it('fills only missing ones and never overwrites an existing previewUrl', () => {
    const next = fillPreviews(tour, {
      'https://s/a.jpg': 'https://s/a-preview.jpg',
      'https://s/b.jpg': 'https://s/b-preview.jpg',
    });
    expect(next.nodes[0].previewUrl).toBe('https://s/a-preview.jpg');
    expect(next.nodes[1].previewUrl).toBe('https://s/b-preview-a-mano.jpg');
    expect(next.nodes[2]).toEqual(tour.nodes[2]);
    expect(next.initialNodeId).toBe('a');
    expect(tour.nodes[0].previewUrl).toBeUndefined();
  });
});

describe('rutas de storage', () => {
  it('previewPathFor pone -preview.jpg al lado del original', () => {
    expect(previewPathFor('tours/123-abc.jpg')).toBe('tours/123-abc-preview.jpg');
    expect(previewPathFor('tours/123-abc.png')).toBe('tours/123-abc-preview.jpg');
    expect(previewPathFor('tours/sin-ext')).toBe('tours/sin-ext-preview.jpg');
  });

  it('storagePathFromPublicUrl saca el path del bucket o null si es de otro lado', () => {
    expect(storagePathFromPublicUrl('https://x.supabase.co/storage/v1/object/public/project-media/tours/1-a.jpg', 'project-media')).toBe('tours/1-a.jpg');
    expect(storagePathFromPublicUrl('https://otro.com/a.jpg', 'project-media')).toBeNull();
  });
});

describe('fetchAllPages', () => {
  it('keeps asking for pages until one comes back short (PostgREST caps each answer)', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: i }));
    const asked: [number, number][] = [];
    const all = await fetchAllPages(async (from, to) => {
      asked.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    }, 1000);
    expect(all).toHaveLength(2500);
    expect(asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('stops on an exact multiple with one empty page, and throws on error', async () => {
    const rows = Array.from({ length: 4 }, (_, i) => ({ id: i }));
    expect(await fetchAllPages(async (from, to) => ({ data: rows.slice(from, to + 1), error: null }), 2)).toHaveLength(4);
    await expect(fetchAllPages(async () => ({ data: null, error: { message: 'boom' } }), 2)).rejects.toThrow('boom');
  });
});

import { describe, it, expect } from 'vitest';
import { tourData } from './schema-parts';

describe('tourData schema', () => {
  const tour = (node: Record<string, unknown>) => ({ initialNodeId: 'a', nodes: [{ id: 'a', name: 'A', imageUrl: 'https://s/a.jpg', ...node }] });

  it('accepts a normal previewUrl and a node without one', () => {
    expect(tourData.safeParse(tour({ previewUrl: 'https://s/a-preview.jpg' })).success).toBe(true);
    expect(tourData.safeParse(tour({})).success).toBe(true);
  });

  it('rejects a javascript: previewUrl like it does for imageUrl', () => {
    expect(tourData.safeParse(tour({ imageUrl: 'javascript:alert(1)' })).success).toBe(false);
    expect(tourData.safeParse(tour({ previewUrl: 'javascript:alert(1)' })).success).toBe(false);
  });
});

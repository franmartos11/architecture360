import { describe, it, expect } from 'vitest';
import { tourFirstOrder } from './unit-tabs';

describe('tourFirstOrder', () => {
  it('con tourFirst pone tour360 al frente y conserva el resto', () => {
    expect(tourFirstOrder(['plano', 'planta3d', 'tour360', 'galeria'], true)).toEqual(['tour360', 'plano', 'planta3d', 'galeria']);
  });
  it('sin tourFirst no toca el orden; sin tour360 tampoco', () => {
    expect(tourFirstOrder(['plano', 'tour360'], false)).toEqual(['plano', 'tour360']);
    expect(tourFirstOrder(['plano', 'galeria'], true)).toEqual(['plano', 'galeria']);
  });
});

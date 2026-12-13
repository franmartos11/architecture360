import { describe, it, expect } from 'vitest';
import { fichaHref } from './href';

const U = '11111111-1111-4111-8111-111111111111';

describe('fichaHref', () => {
  it('sin ref', () => {
    expect(fichaHref('torre-sol', U, null)).toBe(`/api/ficha/torre-sol/${U}`);
  });
  it('con ref', () => {
    expect(fichaHref('torre-sol', U, 'inmo-sur')).toBe(`/api/ficha/torre-sol/${U}?ref=inmo-sur`);
  });
  it('en castellano, igual que sin idioma', () => {
    expect(fichaHref('torre-sol', U, null, 'es')).toBe(`/api/ficha/torre-sol/${U}`);
    expect(fichaHref('torre-sol', U, 'inmo-sur', 'es')).toBe(`/api/ficha/torre-sol/${U}?ref=inmo-sur`);
  });
  it('en inglés suma lang=en', () => {
    expect(fichaHref('x', 'u', null, 'en')).toBe('/api/ficha/x/u?lang=en');
    expect(fichaHref('torre-sol', U, 'inmo-sur', 'en')).toBe(`/api/ficha/torre-sol/${U}?ref=inmo-sur&lang=en`);
  });
});

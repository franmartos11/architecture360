import { describe, expect, it } from 'vitest';
import { leadLocale, marcaIdioma } from './lead-locale';

describe('leadLocale', () => {
  it('solo "en" es inglés', () => {
    expect(leadLocale('en')).toBe('en');
    for (const v of ['es', 'EN', 'pt', '', null, undefined, 3]) expect(leadLocale(v)).toBe('es');
  });
});

describe('marcaIdioma', () => {
  it('marca solo el inglés', () => {
    expect(marcaIdioma('en')).toBe('Habla inglés');
    expect(marcaIdioma('es')).toBeNull();
  });
});

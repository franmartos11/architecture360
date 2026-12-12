import { describe, it, expect } from 'vitest';
import { filtrosDeUrl, urlDeFiltros, FILTROS_POR_DEFECTO } from './proyectos-filtros';

describe('filtros de Mis proyectos en la dirección', () => {
  it('ida y vuelta', () => {
    const f = { q: 'torre sur', estado: 'draft' as const, orden: 'falta' as const };
    const url = urlDeFiltros(f);
    expect(url).toBe('?q=torre+sur&estado=borradores&orden=falta');
    expect(filtrosDeUrl(new URLSearchParams(url))).toEqual(f);
  });

  it('por defecto no deja nada en la dirección', () => {
    expect(urlDeFiltros(FILTROS_POR_DEFECTO)).toBe('');
    expect(urlDeFiltros({ ...FILTROS_POR_DEFECTO, q: '   ' })).toBe('');
  });

  it('lo que no se entiende queda por defecto (y la búsqueda se acota)', () => {
    expect(filtrosDeUrl({ estado: 'todos', orden: 'precio' })).toEqual(FILTROS_POR_DEFECTO);
    expect(filtrosDeUrl({ q: ['a', 'b'], estado: 'publicados' })).toEqual({ q: 'a', estado: 'published', orden: 'editados' });
    expect(filtrosDeUrl({ q: 'x'.repeat(300) }).q).toHaveLength(100);
  });
});

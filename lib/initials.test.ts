import { describe, it, expect } from 'vitest';
import { initials } from './initials';

describe('initials', () => {
  it('toma la inicial de las dos primeras palabras del nombre', () => {
    expect(initials('Francisco Martos')).toBe('FM');
    expect(initials('  ana   maría  pérez ')).toBe('AM');
  });
  it('con una sola palabra usa una inicial', () => {
    expect(initials('Anisa')).toBe('A');
  });
  it('sin nombre usa la primera letra del mail', () => {
    expect(initials(null, 'anisa.ibarra@x.com')).toBe('A');
    expect(initials('   ', 'bruno@x.com')).toBe('B');
  });
  it('sin nada devuelve ?', () => {
    expect(initials('', null)).toBe('?');
    expect(initials(null)).toBe('?');
  });
});

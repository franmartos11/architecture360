import { describe, it, expect } from 'vitest';
import { resumenCorto } from './meta-description';

describe('resumenCorto', () => {
  it('un texto corto queda igual', () => {
    expect(resumenCorto('Dúplex con patio en Córdoba.')).toBe('Dúplex con patio en Córdoba.');
  });

  it('se queda con el primer párrafo y junta los saltos de línea', () => {
    expect(resumenCorto('Primera línea\nsigue acá.\n\nSegundo párrafo.')).toBe('Primera línea sigue acá.');
  });

  it('corta en la última oración que entra en 160 caracteres', () => {
    const a = 'A'.repeat(90) + '.';
    const b = ' ' + 'B'.repeat(60) + '.';
    const c = ' ' + 'C'.repeat(60) + '.';
    expect(resumenCorto(a + b + c)).toBe(a + b);
  });

  it('si la primera oración ya es larga, corta en una palabra con «…»', () => {
    const r = resumenCorto('palabra '.repeat(40));
    expect(r.length).toBeLessThanOrEqual(160);
    expect(r.endsWith('palabra…')).toBe(true);
  });
});

import { describe, it, expect } from 'vitest';
import { escapeForOrIlike } from './postgrest-search';

describe('escapeForOrIlike', () => {
  it('escapa % y _ para ILIKE', () => {
    expect(escapeForOrIlike('50%_off')).toBe('50\\%\\_off');
  });
  it('escapa la barra invertida', () => {
    expect(escapeForOrIlike('a\\b')).toBe('a\\\\b');
  });
  it('saca los caracteres que rompen .or()', () => {
    expect(escapeForOrIlike('a,b(c)"d')).toBe('abcd');
  });
  it('recorta espacios de los bordes', () => {
    expect(escapeForOrIlike('  juan  ')).toBe('juan');
  });
  it('recorta a 100 caracteres', () => {
    expect(escapeForOrIlike('x'.repeat(150))).toHaveLength(100);
  });
});

import { describe, it, expect } from 'vitest';
import { isPlatformAdminEmail } from './platform-admin';

describe('isPlatformAdminEmail', () => {
  it('ignora mayúsculas y espacios', () => {
    expect(isPlatformAdminEmail('FranMartos11@gmail.com')).toBe(true);
    expect(isPlatformAdminEmail(' franmartos11@gmail.com ')).toBe(true);
  });
  it('rechaza otros, null y vacío', () => {
    expect(isPlatformAdminEmail('otro@gmail.com')).toBe(false);
    expect(isPlatformAdminEmail(null)).toBe(false);
    expect(isPlatformAdminEmail(undefined)).toBe(false);
    expect(isPlatformAdminEmail('')).toBe(false);
  });
});

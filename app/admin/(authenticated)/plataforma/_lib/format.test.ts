import { describe, it, expect } from 'vitest';
import { fmtDate, fmtDateTime, fmtTime } from './format';

// Como en Vercel: el servidor corre en UTC; lo que se pinta tiene que coincidir
// con el navegador (Argentina), si no la hidratación no coincide.
process.env.TZ = 'UTC';

// 11 de diciembre 01:30 UTC = 10 de diciembre 22:30 en Argentina.
const LATE = '2026-12-11T01:30:00.000Z';

describe('formatos de Plataforma en hora Argentina', () => {
  it('fmtDate: el día argentino', () => {
    expect(fmtDate(LATE)).toBe('10/12/2026');
    expect(fmtDate(null)).toBe('—');
  });

  it('fmtDateTime: día y hora argentinos, en 24 h', () => {
    const s = fmtDateTime(LATE);
    expect(s).toContain('10/12');
    expect(s).toContain('22:30');
  });

  it('fmtTime: la hora argentina, en 24 h', () => {
    expect(fmtTime(LATE)).toBe('22:30');
  });
});

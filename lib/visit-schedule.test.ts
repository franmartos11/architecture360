import { describe, it, expect } from 'vitest';
import { slotTimes, validarTurno } from './visit-schedule';

const NOW = new Date('2026-12-10T15:00:00Z');

describe('slotTimes', () => {
  it('sin agenda del bot: de 9:00 a 18:30 cada 30 min', () => {
    const s = slotTimes(null, '2026-12-14');
    expect(s[0]).toBe('09:00');
    expect(s[s.length - 1]).toBe('18:30');
    expect(s).toHaveLength(20);
  });
  it('con agenda activa: solo las franjas del día', () => {
    const cfg = { activo: true, duracion_min: 45, franjas: { '1': [['10:00', '12:00']] } };
    expect(slotTimes(cfg, '2026-12-14')).toEqual(['10:00', '10:30', '11:00', '11:30']);
    expect(slotTimes(cfg, '2026-12-15')).toEqual([]);
  });
  it('la duración recorta el final', () => {
    expect(slotTimes(null, '2026-12-14', 60).pop()).toBe('18:00');
  });
});

describe('validarTurno', () => {
  it('guarda inicio y fin en hora Argentina', () => {
    const r = validarTurno('2026-12-15', '10:30', 30, NOW);
    expect(r.ok && r.start.toISOString()).toBe('2026-12-15T13:30:00.000Z');
    expect(r.ok && r.end.toISOString()).toBe('2026-12-15T14:00:00.000Z');
  });
  it('rechaza fuera de rango, fuera de grilla y pasado', () => {
    expect(validarTurno('2026-12-15', '08:30', 30, NOW).ok).toBe(false);
    expect(validarTurno('2026-12-15', '18:45', 30, NOW).ok).toBe(false);
    expect(validarTurno('2026-12-15', '18:30', 45, NOW).ok).toBe(false);
    expect(validarTurno('2026-12-15', '10:15', 30, NOW).ok).toBe(false);
    expect(validarTurno('2026-12-09', '10:00', 30, NOW).ok).toBe(false);
    expect(validarTurno('2026-13-40', '10:00', 30, NOW).ok).toBe(false);
  });
});

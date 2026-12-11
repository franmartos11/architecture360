import { describe, it, expect } from 'vitest';
import { fmtDuracion, tiemposDeRespuesta } from './response-times';

const H = 3_600_000;
const t0 = Date.parse('2026-12-01T10:00:00Z');
const at = (ms: number) => new Date(t0 + ms).toISOString();

describe('tiemposDeRespuesta', () => {
  it('toma el primer cambio de etapa de cada consulta y se lo cuenta a quien lo hizo', () => {
    const leads = [{ id: 'a', created_at: at(0) }, { id: 'b', created_at: at(0) }, { id: 'c', created_at: at(0) }];
    const eventos = [
      { lead_id: 'a', user_id: 'u2', created_at: at(5 * H) }, // segundo cambio: no cuenta
      { lead_id: 'a', user_id: 'u1', created_at: at(1 * H) },
      { lead_id: 'b', user_id: 'u1', created_at: at(3 * H) },
      { lead_id: 'c', user_id: 'u2', created_at: at(30 * H) },
      { lead_id: 'otra', user_id: 'u2', created_at: at(1) }, // fuera del período
    ];
    const r = tiemposDeRespuesta(leads, eventos, []);
    expect(r.respondidas).toBe(3);
    expect(r.medianaMs).toBe(3 * H);
    expect(r.filas).toEqual([
      { userId: 'u1', respondidas: 2, medianaMs: 2 * H, enElDia: 2, sinResponder: 0 },
      { userId: 'u2', respondidas: 1, medianaMs: 30 * H, enElDia: 0, sinResponder: 0 },
    ]);
  });

  it('suma las sin responder por responsable; las sin asignar van al final', () => {
    const r = tiemposDeRespuesta([], [], [{ assigned_to: null }, { assigned_to: 'u3' }, { assigned_to: 'u3' }]);
    expect(r.filas).toEqual([
      { userId: 'u3', respondidas: 0, medianaMs: null, enElDia: 0, sinResponder: 2 },
      { userId: null, respondidas: 0, medianaMs: null, enElDia: 0, sinResponder: 1 },
    ]);
    expect(r.medianaMs).toBeNull();
  });

  it('un cambio sin persona (bot, o alguien que ya no está) cuenta en el total, no en una fila', () => {
    const r = tiemposDeRespuesta([{ id: 'a', created_at: at(0) }], [{ lead_id: 'a', user_id: null, created_at: at(H) }], []);
    expect(r.respondidas).toBe(1);
    expect(r.filas).toEqual([]);
  });
});

describe('fmtDuracion', () => {
  it('redondea para leer de un vistazo', () => {
    expect(fmtDuracion(20_000)).toBe('menos de 1 min');
    expect(fmtDuracion(12 * 60_000)).toBe('12 min');
    expect(fmtDuracion(3.4 * H)).toBe('3 h');
    expect(fmtDuracion(24 * H)).toBe('1 día');
    expect(fmtDuracion(36 * H)).toBe('1,5 días');
    expect(fmtDuracion(15.4 * 24 * H)).toBe('15 días');
  });
});

import { describe, it, expect } from 'vitest';
import { asuntoAviso, avisoQueToca, diasHastaVencer, textoAviso, type TrialNoticeKind } from './trial-notices';

// El cron corre a las 12:00 UTC = 9:00 de Argentina (UTC-3).
const now = new Date('2026-12-12T12:00:00Z'); // sábado 12/12, 9:00 AR
const set = (...k: TrialNoticeKind[]) => new Set<TrialNoticeKind>(k);

describe('diasHastaVencer (por fecha de Argentina)', () => {
  it('vence mañana a las 15:00 AR → 1', () => expect(diasHastaVencer('2026-12-13T18:00:00Z', now)).toBe(1));
  it('vence hoy a las 15:00 AR → 0', () => expect(diasHastaVencer('2026-12-12T18:00:00Z', now)).toBe(0));
  it('vence hoy a las 23:30 AR (ya 13/12 en UTC) → 0', () => expect(diasHastaVencer('2026-12-13T02:30:00Z', now)).toBe(0));
  it('vence mañana a las 00:30 AR → 1', () => expect(diasHastaVencer('2026-12-13T03:30:00Z', now)).toBe(1));
});

describe('avisoQueToca', () => {
  it('vence mañana 15:00 AR, corrida 9:00 AR → 1d', () =>
    expect(avisoQueToca('2026-12-13T18:00:00Z', now, set())).toBe('1d'));
  it('vence hoy 15:00 AR, corrida 9:00 AR → nada (no se dice "mañana"; sigue el de vencida)', () =>
    expect(avisoQueToca('2026-12-12T18:00:00Z', now, set())).toBeNull());
  it('a 7 días de calendario (19/12 15:00 AR) → 7d con N=7', () => {
    const ends = '2026-12-19T18:00:00Z';
    expect(avisoQueToca(ends, now, set())).toBe('7d');
    expect(diasHastaVencer(ends, now)).toBe(7);
    expect(textoAviso('7d', diasHastaVencer(ends, now))).toBe(
      'Te quedan 7 días de prueba en Atrium. Si querés seguir, respondé este mensaje o tocá «Quiero seguir» en el panel.',
    );
  });
  it('a 5 días sin nada enviado → 7d con N=5', () => {
    const ends = '2026-12-17T18:00:00Z';
    expect(avisoQueToca(ends, now, set())).toBe('7d');
    expect(textoAviso('7d', diasHastaVencer(ends, now))).toBe(
      'Te quedan 5 días de prueba en Atrium. Si querés seguir, respondé este mensaje o tocá «Quiero seguir» en el panel.',
    );
    expect(asuntoAviso('7d', 5)).toBe('Te quedan 5 días de prueba en Atrium');
  });
  it('a 8 días de calendario → nada', () => expect(avisoQueToca('2026-12-20T18:00:00Z', now, set())).toBeNull());
  it('a 10 días → nada', () => expect(avisoQueToca('2026-12-22T18:00:00Z', now, set())).toBeNull());
  it('vencida con 7d enviado → vencida', () => expect(avisoQueToca('2026-12-12T11:00:00Z', now, set('7d'))).toBe('vencida'));
  it('vencida ya avisada → nada', () => expect(avisoQueToca('2026-12-12T11:00:00Z', now, set('vencida'))).toBeNull());
  it('justo en el vencimiento cuenta como vencida', () => expect(avisoQueToca(now.toISOString(), now, set())).toBe('vencida'));
  it('a 5 días con 7d enviado → nada', () => expect(avisoQueToca('2026-12-17T18:00:00Z', now, set('7d'))).toBeNull());
  it('vence mañana con 7d enviado y sin 1d → 1d', () => expect(avisoQueToca('2026-12-13T18:00:00Z', now, set('7d'))).toBe('1d'));
  it('vence mañana con 1d ya enviado → nada', () => expect(avisoQueToca('2026-12-13T18:00:00Z', now, set('1d'))).toBeNull());
});

describe('textoAviso', () => {
  it('usa los textos acordados', () => {
    expect(textoAviso('1d', 1)).toBe('Mañana termina tu prueba de Atrium. Si querés seguir, respondé este mensaje o tocá «Quiero seguir» en el panel.');
    expect(textoAviso('vencida', 0)).toBe('Tu prueba de Atrium terminó. Tu sitio dejó de estar en línea; todo lo que cargaste sigue guardado. Respondé este mensaje para seguir.');
  });
});

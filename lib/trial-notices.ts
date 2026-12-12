// Avisos de vencimiento de la prueba de 30 días (cron /api/cron/pruebas).
// Lógica pura: qué aviso toca y qué texto lleva. El cron hace el resto.
import { TRIAL_WARN_DAYS } from './trial';

export type TrialNoticeKind = '7d' | '1d' | 'vencida';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Argentina es UTC-3 todo el año (sin horario de verano). */
const AR_OFFSET_MS = -3 * 60 * 60 * 1000;

/** Día calendario de Argentina (America/Argentina/Buenos_Aires) como número de día. */
function diaArgentina(d: Date): number {
  return Math.floor((d.getTime() + AR_OFFSET_MS) / DAY_MS);
}

/**
 * Días de calendario argentino entre hoy y el día en que vence la prueba:
 * 0 si vence hoy, 1 si vence mañana. El cron corre a las 9:00 de Argentina,
 * así que "mañana" se cuenta por fecha y no por horas.
 */
export function diasHastaVencer(trialEndsAt: string, now: Date): number {
  return diaArgentina(new Date(trialEndsAt)) - diaArgentina(now);
}

/**
 * Un solo aviso por corrida: el más urgente que falte. Vencida → 'vencida'
 * aunque falten los otros; si vence mañana → '1d'; si vence hoy (más tarde)
 * no se avisa nada (sigue el de vencida); si vence en 2 a 7 días → '7d'; si
 * no, ninguno.
 */
export function avisoQueToca(trialEndsAt: string, now: Date, enviados: Set<TrialNoticeKind>): TrialNoticeKind | null {
  if (new Date(trialEndsAt).getTime() <= now.getTime()) return enviados.has('vencida') ? null : 'vencida';
  const dias = diasHastaVencer(trialEndsAt, now);
  if (dias <= 0) return null;
  if (dias === 1) return enviados.has('1d') ? null : '1d';
  if (dias <= TRIAL_WARN_DAYS) return enviados.has('7d') ? null : '7d';
  return null;
}

const SEGUIR = 'Si querés seguir, respondé este mensaje o tocá «Quiero seguir» en el panel.';

/** Mismo texto por WhatsApp y por mail. `dias` es diasHastaVencer (solo lo usa '7d'). */
export function textoAviso(kind: TrialNoticeKind, dias: number): string {
  switch (kind) {
    case '7d':
      return `Te quedan ${dias} días de prueba en Atrium. ${SEGUIR}`;
    case '1d':
      return `Mañana termina tu prueba de Atrium. ${SEGUIR}`;
    case 'vencida':
      return 'Tu prueba de Atrium terminó. Tu sitio dejó de estar en línea; todo lo que cargaste sigue guardado. Respondé este mensaje para seguir.';
  }
}

export function asuntoAviso(kind: TrialNoticeKind, dias: number): string {
  switch (kind) {
    case '7d':
      return `Te quedan ${dias} días de prueba en Atrium`;
    case '1d':
      return 'Mañana termina tu prueba de Atrium';
    case 'vencida':
      return 'Tu prueba de Atrium terminó';
  }
}

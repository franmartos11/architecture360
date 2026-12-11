// Agendar una visita desde el panel: grilla de turnos y validación. Todo en hora
// de Argentina (UTC-3 fijo), igual que la agenda del bot (lib/whatsapp-bot/visitas.ts).
// Sin imports de next/react.

import { instanteAR, normalizarConfigVisitas, fechaAR, type ConfigVisitas } from '@/lib/whatsapp-bot/visitas';

export const SCHEDULE_START_HOUR = 9;
export const SCHEDULE_END_HOUR = 19;
export const SCHEDULE_MINUTES = [30, 45, 60] as const;
export const SCHEDULE_STEP = 30;
/** El mismo texto que da el bot cuando otra visita tomó el turno. */
export const TURNO_OCUPADO = 'Ese turno se acaba de ocupar.';

const toMin = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Horarios "HH:MM" de un día: los de la agenda del bot si la tiene activa, si no de 9 a 19 cada 30 min. */
export function slotTimes(rawConfig: unknown, fecha: string, minutes = 30): string[] {
  const config: ConfigVisitas | null = normalizarConfigVisitas(rawConfig);
  const lo = SCHEDULE_START_HOUR * 60;
  const hi = SCHEDULE_END_HOUR * 60;
  const out: string[] = [];
  if (config?.activo) {
    const wd = new Date(`${fecha}T12:00:00-03:00`).getUTCDay();
    for (const [a, b] of config.franjas[String(wd) as keyof ConfigVisitas['franjas']] ?? []) {
      for (let m = Math.ceil(toMin(a) / SCHEDULE_STEP) * SCHEDULE_STEP; m + minutes <= toMin(b); m += SCHEDULE_STEP) {
        if (m >= lo && m + minutes <= hi && !out.includes(hhmm(m))) out.push(hhmm(m));
      }
    }
    return out.sort();
  }
  for (let m = lo; m + minutes <= hi; m += SCHEDULE_STEP) out.push(hhmm(m));
  return out;
}

export type TurnoCheck = { ok: true; start: Date; end: Date } | { ok: false; error: string };

/** Fecha y hora → inicio y fin; en la grilla de 30 min, entre 9 y 19 h y a futuro. */
export function validarTurno(date: string, time: string, minutes: number, now: Date): TurnoCheck {
  const start = instanteAR(date, time);
  if (!start || !/^\d{2}:\d{2}$/.test(time) || date !== fechaAR(start)) return { ok: false, error: 'Fecha u hora inválida.' };
  const m = toMin(time);
  if (m % SCHEDULE_STEP !== 0) return { ok: false, error: 'Los horarios son cada 30 minutos (en punto o y media).' };
  if (!(SCHEDULE_MINUTES as readonly number[]).includes(minutes)) return { ok: false, error: 'Duración inválida.' };
  if (m < SCHEDULE_START_HOUR * 60 || m + minutes > SCHEDULE_END_HOUR * 60) {
    return { ok: false, error: `La visita tiene que terminar entre las ${SCHEDULE_START_HOUR}:00 y las ${SCHEDULE_END_HOUR}:00.` };
  }
  if (start.getTime() <= now.getTime()) return { ok: false, error: 'Ese horario ya pasó.' };
  return { ok: true, start, end: new Date(start.getTime() + minutes * 60_000) };
}

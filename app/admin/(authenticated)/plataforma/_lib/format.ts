import { COMPANY_ROLE_LABELS, isCompanyRole } from '@/lib/company-roles';
import type { CompanySignal } from '@/lib/platform-overview';
import type { MotivoRepetida } from '@/lib/platform-duplicates';
import { trialDaysLeft } from '@/lib/trial';
import type { Status, SupportLogRow } from './types';

export const roleLabel = (role: string | undefined) => (isCompanyRole(role) ? COMPANY_ROLE_LABELS[role] : role ?? '—');

export const SECTION_TITLE = 'm-0 text-xs font-semibold uppercase tracking-wide text-gray-500';

// En hora Argentina y en 24 h, también en el servidor (Vercel corre en UTC y el
// formato de hora por defecto depende de la versión de ICU): si no, lo que pinta
// el servidor y lo que hidrata el navegador no coinciden.
export const AR_TZ = 'America/Argentina/Buenos_Aires';
export const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-AR', { timeZone: AR_TZ }) : '—');
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { timeZone: AR_TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { timeZone: AR_TZ, hour: '2-digit', minute: '2-digit', hour12: false });
export const fmtUsd = (n: number) => `USD ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "hoy", "ayer", "hace n días" o "nunca" a partir de los días desde el último ingreso. */
export const daysLabel = (d: number | null) => (d === null ? 'nunca' : d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`);

// Cómo terminó una sesión del registro.
export function supportOutcome(r: SupportLogRow, activeId: string | null): string {
  if (r.id === activeId) return `activa hasta las ${fmtTime(r.expiresAt)}`;
  if (r.endedAt && r.endedAt < r.expiresAt) return `salió ${fmtDateTime(r.endedAt)}`;
  return `venció ${fmtDateTime(r.expiresAt)}`;
}

export const STATUS_TONE: Record<Status, 'warn' | 'ok' | 'danger' | 'new'> = { pending: 'warn', approved: 'ok', blocked: 'danger', trial: 'new' };
export const STATUS_TEXT: Record<Status, string> = { pending: 'Pendiente', approved: 'Aprobada', blocked: 'Bloqueada', trial: 'En prueba' };

/** "12 días", "1 día" o "Vencida" para una prueba. */
export function trialLabel(trialEndsAt: string | null, now: Date): string {
  if (!trialEndsAt) return 'En prueba';
  const d = trialDaysLeft(trialEndsAt, now);
  return d === 0 ? 'Vencida' : `${d} ${d === 1 ? 'día' : 'días'}`;
}

export const MOTIVO_TEXT: Record<MotivoRepetida, string> = { dominio: 'mismo dominio de mail', direccion: 'misma ubicación', nombre: 'mismo nombre' };
/** "mismo dominio de mail, mismo nombre" (sin repetir motivos). */
export const motivosText = (r: { motivo: MotivoRepetida }[]) => [...new Set(r.map((x) => MOTIVO_TEXT[x.motivo]))].join(', ');
export const SIGNAL_TONE: Record<CompanySignal, 'danger' | 'neutral' | 'warn' | 'new'> = { inactive: 'danger', quiet: 'neutral', full: 'warn', uncontacted: 'new' };
export const signalLabel = (s: CompanySignal, uncontacted: number) =>
  s === 'inactive' ? 'Sin ingresar +30 d' : s === 'quiet' ? 'Sin consultas' : s === 'full' ? 'Cupo lleno' : `${uncontacted} sin contactar`;

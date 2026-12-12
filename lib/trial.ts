// Prueba de 30 días: los topes en un solo lugar y los dos criterios de
// "empresa activa" que también tiene la base (company_can_edit y
// company_is_live en supabase/schema.sql, bloque "Prueba de 30 días").
// Spec: docs/superpowers/specs/2026-12-12-prueba-30-dias-design.md
import type { CompanyStatus } from './company-roles';

export const TRIAL_DAYS = 30;
export const TRIAL_MAX_PROJECTS = 1;
/** Minutos que vale el código que se manda por WhatsApp. */
export const TRIAL_CODE_MINUTES = 30;
/** Respuestas de IA por día y por proyecto en el chat del sitio durante la prueba. */
export const TRIAL_CHAT_TURNS_PER_DAY = 50;
/** Desde cuántos días antes del vencimiento la banda pasa a tono de aviso. */
export const TRIAL_WARN_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Puede entrar al panel y editar: aprobada o en prueba, vencida o no. */
export function companyCanEdit(status: CompanyStatus): boolean {
  return status === 'approved' || status === 'trial';
}

/** En línea (sitio público, chat, publicar, crear proyectos): aprobada o prueba vigente. */
export function companyIsLive(status: CompanyStatus, trialEndsAt: string | null, now: Date): boolean {
  if (status === 'approved') return true;
  if (status !== 'trial' || !trialEndsAt) return false;
  return new Date(trialEndsAt).getTime() > now.getTime();
}

/** Días enteros que le quedan a la prueba, redondeando hacia arriba; 0 si ya venció. */
export function trialDaysLeft(trialEndsAt: string, now: Date): number {
  const ms = new Date(trialEndsAt).getTime() - now.getTime();
  return ms > 0 ? Math.ceil(ms / DAY_MS) : 0;
}

function cryptoRandom(): number {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

/** Código de 6 dígitos (con ceros a la izquierda). random devuelve [0, 1). */
export function generateTrialCode(random: () => number = cryptoRandom): string {
  const n = Math.min(999_999, Math.max(0, Math.floor(random() * 1_000_000)));
  return String(n).padStart(6, '0');
}

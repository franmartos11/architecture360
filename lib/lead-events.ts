// Historial de una consulta (tabla lead_events). Puro: las rutas
// /api/admin/leads/[id] y /api/admin/empresa/consultas/nueva arman los eventos
// con esto y los escriben con service role.

import { sanitizeMultiline } from '@/lib/sanitize';
import { arrivalText } from '@/lib/lead-sources';

export const LEAD_EVENT_KINDS = ['nota', 'etapa', 'responsable', 'proximo_paso', 'visita', 'descartada', 'recuperada', 'contacto', 'unidad'] as const;
export type LeadEventKind = (typeof LEAD_EVENT_KINDS)[number];

export const NOTE_MAX = 2000;

const STAGE_LABEL: Record<string, string> = { nuevo: 'Nuevo', contactado: 'Contactado', negociacion: 'Negociación', cerrado: 'Cerrado' };

/** Las columnas de leads que mira el diff. */
export interface LeadSnapshot {
  status: string | null;
  assigned_to: string | null;
  next_step: string | null;
  next_step_at: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  unit_id: string | null;
  unit_name: string | null;
  discarded_at: string | null;
}

/** Lo que llega ya validado del PATCH. */
export interface LeadPatch {
  status?: string;
  assignedTo?: string | null;
  nextStep?: string | null;
  nextStepAt?: string | null;
  name?: string;
  email?: string | null;
  phone?: string | null;
  unitId?: string | null;
  discarded?: boolean;
}

export interface EventDraft { kind: LeadEventKind; body: string }

export interface DiffContext {
  /** Nombre a mostrar del nuevo responsable. */
  assigneeLabel?: string | null;
  /** Código de la unidad nueva. */
  unitName?: string | null;
  now?: Date;
}

const blank = (v: string | null | undefined) => (v === undefined || v === null || v.trim() === '' ? null : v.trim());
const dmy = (iso: string) => iso.split('-').reverse().join('/');

/** Compara el patch con la fila actual: devuelve las columnas a escribir y un evento por campo que cambió de verdad. */
export function diffLeadChanges(before: LeadSnapshot, patch: LeadPatch, ctx: DiffContext = {}): { updates: Record<string, unknown>; events: EventDraft[] } {
  const updates: Record<string, unknown> = {};
  const events: EventDraft[] = [];

  if (patch.status !== undefined && patch.status !== before.status) {
    updates.status = patch.status;
    events.push({ kind: 'etapa', body: `Etapa: ${STAGE_LABEL[before.status ?? 'nuevo'] ?? before.status} → ${STAGE_LABEL[patch.status] ?? patch.status}` });
  }

  if (patch.assignedTo !== undefined && patch.assignedTo !== before.assigned_to) {
    updates.assigned_to = patch.assignedTo;
    events.push({ kind: 'responsable', body: `Responsable: ${patch.assignedTo === null ? 'sin asignar' : ctx.assigneeLabel || 'otra persona'}` });
  }

  const step = patch.nextStep === undefined ? undefined : blank(patch.nextStep);
  const stepAt = patch.nextStepAt === undefined ? undefined : patch.nextStepAt;
  const stepChanged = step !== undefined && step !== before.next_step;
  const stepAtChanged = stepAt !== undefined && stepAt !== before.next_step_at;
  if (stepChanged) updates.next_step = step;
  if (stepAtChanged) updates.next_step_at = stepAt;
  if (stepChanged || stepAtChanged) {
    const text = stepChanged ? step : before.next_step;
    const at = stepAtChanged ? stepAt : before.next_step_at;
    const body = !text && !at ? 'sin definir' : `${text ?? 'sin texto'}${at ? ` (${dmy(at)})` : ''}`;
    events.push({ kind: 'proximo_paso', body: `Próximo paso: ${body}` });
  }

  if (patch.discarded === true && before.discarded_at === null) {
    updates.discarded_at = (ctx.now ?? new Date()).toISOString();
    events.push({ kind: 'descartada', body: 'Consulta descartada' });
  } else if (patch.discarded === false && before.discarded_at !== null) {
    updates.discarded_at = null;
    events.push({ kind: 'recuperada', body: 'Consulta recuperada' });
  }

  const changedContact: string[] = [];
  if (patch.name !== undefined && blank(patch.name) !== before.name) { updates.name = blank(patch.name); changedContact.push('nombre'); }
  if (patch.email !== undefined && blank(patch.email) !== before.email) { updates.email = blank(patch.email); changedContact.push('email'); }
  if (patch.phone !== undefined && blank(patch.phone) !== before.phone) { updates.phone = blank(patch.phone); changedContact.push('teléfono'); }
  if (changedContact.length > 0) events.push({ kind: 'contacto', body: `Contacto actualizado: ${changedContact.join(', ')}` });

  if (patch.unitId !== undefined && patch.unitId !== before.unit_id) {
    updates.unit_id = patch.unitId;
    updates.unit_name = patch.unitId === null ? null : (ctx.unitName ?? null);
    events.push({ kind: 'unidad', body: `Unidad: ${patch.unitId === null ? 'sin unidad' : ctx.unitName || 'asignada'}` });
  }

  return { updates, events };
}

export interface LeadEventRow { lead_id: string; project_id: string; user_id: string | null; kind: LeadEventKind; body: string }

export function buildEventRows(events: EventDraft[], ctx: { leadId: string; projectId: string; userId: string | null }): LeadEventRow[] {
  return events.map((e) => ({ lead_id: ctx.leadId, project_id: ctx.projectId, user_id: ctx.userId, kind: e.kind, body: e.body }));
}

export interface TimelineEvent {
  id: string;
  kind: LeadEventKind | 'llegada';
  body: string | null;
  created_at: string;
  user_id: string | null;
  synthetic: boolean;
}

/** El primer ítem del historial, sacado de la propia consulta (no hay fila en lead_events). */
export function arrivalEvent(lead: { created_at: string; source: string | null }): TimelineEvent {
  return {
    id: 'arrival',
    kind: 'llegada',
    body: arrivalText(lead.source),
    created_at: lead.created_at,
    user_id: null,
    synthetic: true,
  };
}

/** Eventos (más nuevo primero) con la llegada al final. */
export function withArrival(
  events: { id: string; kind: LeadEventKind; body: string | null; created_at: string; user_id: string | null }[],
  lead: { created_at: string; source: string | null },
): TimelineEvent[] {
  return [...events.map((e) => ({ ...e, synthetic: false })), arrivalEvent(lead)];
}

/** Texto de una nota: recortado, de 1 a 2000 caracteres. */
export function validateNote(raw: unknown): { body: string } | { error: string } {
  if (typeof raw !== 'string') return { error: 'La nota tiene que ser un texto.' };
  const body = sanitizeMultiline(raw); // sin markup ni control; el largo se mide después
  if (body.length === 0) return { error: 'Escribí la nota.' };
  if (body.length > NOTE_MAX) return { error: `La nota no puede pasar de ${NOTE_MAX} caracteres.` };
  return { body };
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { notifyLeadsChanged } from '@/lib/leads-events';
import { useToast } from '@/components/ui/ToastProvider';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { Badge, btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import { LEAD_STAGES, consultaStageLabel, type LeadStage } from '@/lib/company-dashboard';
import { leadUnitName } from '@/lib/lead-display';
import { formatPhoneForDisplay } from '@/lib/phone-format';

// Seguimiento de una consulta (detalle de Consultas, administradores y gestores):
// etapa, responsable, próximo paso con fecha, actividad y nota, unidad,
// contacto, y descartar/recuperar. Habla con PATCH /api/admin/leads/[id] y con
// /api/admin/leads/[id]/eventos; lo que guarda es lo que el servidor devuelve
// (el texto libre se sanea allá).

export interface FollowUpLead {
  id: string;
  projectId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  unitId: string | null;
  unitName: string | null;
  status: string;
  assignedTo: string | null;
  nextStep: string | null;
  nextStepAt: string | null;
}

export interface Assignee { userId: string; label: string }

interface TimelineEvent { id: string; kind: string; body: string | null; created_at: string; user_id: string | null; synthetic?: boolean }
export interface ProjectUnit { id: string; code: string; status: string; building_name?: string | null; floor_number?: number | null }

/** La fila de leads que devuelve el PATCH (snake_case) → los campos del detalle. */
export function leadFromRow(row: Record<string, unknown>): Partial<FollowUpLead> {
  const s = (k: string) => (typeof row[k] === 'string' ? (row[k] as string) : null);
  return {
    name: s('name'), email: s('email'), phone: s('phone'),
    unitId: s('unit_id'), unitName: leadUnitName(s('unit_name')),
    ...(typeof row.status === 'string' ? { status: row.status } : {}),
    assignedTo: s('assigned_to'), nextStep: s('next_step'), nextStepAt: s('next_step_at'),
  };
}

/** Unidades de un proyecto de la empresa (GET /api/admin/units?projectId=…). */
export async function fetchProjectUnits(projectId: string): Promise<ProjectUnit[]> {
  const res = await fetch(`/api/admin/units?projectId=${encodeURIComponent(projectId)}`);
  if (!res.ok) throw new Error(String(res.status));
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

/**
 * Responsables posibles: administradores y gestores de la empresa con la que se
 * trabaja (en modo soporte, la atendida). Si falla, lista vacía.
 */
export async function fetchSalesTeam(): Promise<Assignee[]> {
  try {
    const res = await fetch('/api/admin/empresa/equipo');
    if (!res.ok) return [];
    const body = await res.json();
    if (!Array.isArray(body?.members)) return [];
    return (body.members as { userId: string; name: string }[]).map((m) => ({ userId: m.userId, label: m.name }));
  } catch {
    return [];
  }
}

export const unitLabel = (u: ProjectUnit) => `${u.code}${u.building_name ? ` · ${u.building_name}` : ''}${u.status === 'sold' ? ' (vendida)' : ''}`;

const CLOSED: LeadStage = 'cerrado';
const btn = `${btnSecondary} !min-h-[44px] sm:!min-h-10 !px-4`;
const btnMain = `${btnPrimary} !min-h-[44px] sm:!min-h-10 !px-4`;
const field = `${fieldClass} sm:!min-h-10`;
const linkBtn = 'inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-[13px] font-semibold text-brand-700 hover:underline disabled:opacity-60';
// En hora Argentina, igual en el servidor (UTC) y en el navegador.
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'short', year: 'numeric' });
const labelClass = 'flex flex-col gap-1.5 min-w-0';
const labelText = 'text-[13px] font-medium text-gray-700';
const KIND_LABEL: Record<string, string> = { nota: 'Nota', llegada: 'Llegada' };
// Actividad: las últimas a la vista; las anteriores, con "Ver las N anteriores".
const EVENTS_SHOWN = 5;

async function errorOf(res: Response, fallback: string) {
  const body = await res.json().catch(() => ({}));
  return typeof body?.error === 'string' ? body.error : fallback;
}

export const UNSAVED_MESSAGE = 'Tenés cambios sin guardar. ¿Descartarlos?';

export default function LeadFollowUp({ lead, discarded, members, stageSaving, onStage, onUpdated, onDiscardChange, onDirtyChange, activityTick = 0 }: {
  lead: FollowUpLead;
  discarded: boolean;
  members: Assignee[];
  stageSaving: boolean;
  /** Cambia la etapa (optimista, con su propio aviso si falla). true si quedó guardada. */
  onStage: (stage: string) => Promise<boolean>;
  onUpdated: (patch: Partial<FollowUpLead>) => void;
  /** Después de descartar (true) o recuperar (false). */
  onDiscardChange: (discarded: boolean) => void;
  /** Hay algo sin guardar (próximo paso, nota, contacto o unidad en edición). */
  onDirtyChange?: (dirty: boolean) => void;
  /** Sube cuando pasó algo afuera (ej. se agendó una visita): recarga la actividad. */
  activityTick?: number;
}) {
  const toast = useToast();
  const confirm = useConfirm();

  const [step, setStep] = useState(lead.nextStep ?? '');
  const [stepAt, setStepAt] = useState(lead.nextStepAt ?? '');
  const [busy, setBusy] = useState<string | null>(null);

  const [editingContact, setEditingContact] = useState(false);
  const [contact, setContact] = useState({ name: '', email: '', phone: '' });
  const [contactError, setContactError] = useState('');

  const [units, setUnits] = useState<ProjectUnit[] | null>(null);
  const [pickingUnit, setPickingUnit] = useState(false);
  const [unitDraft, setUnitDraft] = useState(lead.unitId ?? '');

  const [events, setEvents] = useState<TimelineEvent[] | null>(null);
  const [eventsError, setEventsError] = useState(false);
  const [eventsTick, setEventsTick] = useState(0);
  const [note, setNote] = useState('');
  const [allEvents, setAllEvents] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/leads/${lead.id}/eventos`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = await res.json();
        if (!cancelled) { setEvents(Array.isArray(body.events) ? body.events : []); setEventsError(false); }
      })
      .catch(() => { if (!cancelled) setEventsError(true); });
    return () => { cancelled = true; };
  }, [lead.id, eventsTick, activityTick]);

  /** PATCH de la consulta; devuelve lo que guardó el servidor o null si falló (ya avisó). */
  const patch = useCallback(async (body: Record<string, unknown>, fallback = 'No se pudo guardar.') => {
    try {
      const res = await fetch(`/api/admin/leads/${lead.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) { toast(await errorOf(res, fallback), 'error'); return null; }
      const row = await res.json();
      const saved = leadFromRow(row);
      onUpdated(saved);
      setEventsTick((t) => t + 1);
      return saved;
    } catch {
      toast(fallback, 'error');
      return null;
    }
  }, [lead.id, onUpdated, toast]);

  const stepDirty = step.trim() !== (lead.nextStep ?? '') || stepAt !== (lead.nextStepAt ?? '');
  const dirty = stepDirty || note.trim() !== '' || editingContact || (pickingUnit && unitDraft !== (lead.unitId ?? ''));
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const saveStep = async () => {
    setBusy('step');
    const saved = await patch({ nextStep: step.trim() || null, nextStepAt: stepAt || null }, 'No se pudo guardar el próximo paso.');
    if (saved) { setStep(saved.nextStep ?? ''); setStepAt(saved.nextStepAt ?? ''); toast('Seguimiento guardado.'); }
    setBusy(null);
  };

  const changeAssignee = async (userId: string) => {
    setBusy('assignee');
    await patch({ assignedTo: userId || null }, 'No se pudo cambiar el responsable.');
    setBusy(null);
  };

  const startContact = () => {
    setContact({ name: lead.name ?? '', email: lead.email ?? '', phone: lead.phone ?? '' });
    setContactError('');
    setEditingContact(true);
  };
  const saveContact = async () => {
    if (!contact.name.trim()) { setContactError('Poné el nombre.'); return; }
    if (contact.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())) { setContactError('Revisá el mail.'); return; }
    setBusy('contact');
    const saved = await patch({ name: contact.name, email: contact.email, phone: contact.phone }, 'No se pudo guardar el contacto.');
    setBusy(null);
    if (saved) setEditingContact(false);
  };

  const startUnit = async () => {
    setUnitDraft(lead.unitId ?? '');
    setPickingUnit(true);
    if (units) return;
    try { setUnits(await fetchProjectUnits(lead.projectId)); } catch { toast('No se pudieron cargar las unidades.', 'error'); setPickingUnit(false); }
  };
  const saveUnit = async () => {
    setBusy('unit');
    const saved = await patch({ unitId: unitDraft || null }, 'No se pudo cambiar la unidad.');
    setBusy(null);
    if (saved) setPickingUnit(false);
  };

  // Venta cerrada: si la consulta tiene unidad y todavía no figura vendida, se pregunta si marcarla.
  // Volver de etapa nunca la desmarca.
  const offerSold = async () => {
    if (!lead.unitId) return;
    let unit: { code?: string; status?: string };
    try {
      const res = await fetch(`/api/admin/units/${lead.unitId}`);
      if (!res.ok) return;
      unit = await res.json();
    } catch { return; }
    if (unit.status === 'sold') return;
    const code = unit.code || lead.unitName || 'la unidad';
    const yes = await confirm({ title: 'Venta cerrada', message: `¿Marcar ${code} como vendida?`, confirmLabel: 'Marcar como vendida', cancelLabel: 'Ahora no' });
    if (!yes) return;
    try {
      const res = await fetch(`/api/admin/units/${lead.unitId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'sold' }) });
      if (!res.ok) { toast(await errorOf(res, 'No se pudo marcar la unidad como vendida.'), 'error'); return; }
      setUnits((list) => (list ? list.map((u) => (u.id === lead.unitId ? { ...u, status: 'sold' } : u)) : list));
      toast(`${code} quedó como vendida.`);
    } catch {
      toast('No se pudo marcar la unidad como vendida.', 'error');
    }
  };

  const changeStage = async (stage: string) => {
    const ok = await onStage(stage);
    if (!ok) return;
    setEventsTick((t) => t + 1);
    if (stage === CLOSED) await offerSold();
  };

  const toggleDiscard = async () => {
    if (dirty && !(await confirm({ message: UNSAVED_MESSAGE, confirmLabel: 'Descartar cambios', cancelLabel: 'Seguir editando', danger: true }))) return;
    if (!discarded && !(await confirm({ title: 'Descartar consulta', message: 'La consulta sale de la bandeja y de los conteos. Podés recuperarla desde Descartadas.', confirmLabel: 'Descartar', cancelLabel: 'Cancelar', danger: true }))) return;
    setBusy('discard');
    const saved = await patch({ discarded: !discarded }, discarded ? 'No se pudo recuperar la consulta.' : 'No se pudo descartar la consulta.');
    setBusy(null);
    if (saved) {
      toast(discarded ? 'Consulta recuperada.' : 'Consulta descartada.');
      onDiscardChange(!discarded);
      notifyLeadsChanged(); // el menú vuelve a pedir el número de "sin contactar"
    }
  };

  const postNote = async () => {
    const text = note.trim();
    if (!text) return;
    setBusy('note');
    try {
      const res = await fetch(`/api/admin/leads/${lead.id}/eventos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: text }) });
      if (!res.ok) { toast(await errorOf(res, 'No se pudo guardar la nota.'), 'error'); return; }
      const { event } = await res.json();
      setEvents((list) => [event, ...(list ?? [])]);
      setNote('');
    } catch {
      toast('No se pudo guardar la nota.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const known = (LEAD_STAGES as readonly string[]).includes(lead.status);
  const authorOf = (id: string | null) => (id ? members.find((m) => m.userId === id)?.label : undefined);

  return (
    <>
      <div className="px-5 py-4 border-b border-gray-100 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span id="etapa-label" className="text-[13px] font-medium text-gray-700">Etapa</span>
          <button type="button" disabled={busy === 'discard'} onClick={toggleDiscard} className={`${linkBtn} ${discarded ? '' : '!text-gray-600'}`}>
            {discarded ? 'Recuperar consulta' : 'Descartar consulta'}
          </button>
        </div>
        <div role="group" aria-labelledby="etapa-label" className="flex gap-1.5 flex-wrap">
          {!known && <span className="inline-flex items-center min-h-[44px] sm:min-h-10 px-3 rounded-lg border border-gray-300 text-[13px] text-gray-700">{lead.status}</span>}
          {LEAD_STAGES.map((s, i) => {
            const on = lead.status === s;
            return (
              <button
                key={s} type="button" aria-pressed={on} disabled={stageSaving || discarded} onClick={() => changeStage(s)}
                className={`flex-1 basis-[120px] min-h-[44px] sm:min-h-10 rounded-lg border text-[13px] font-medium disabled:opacity-60 transition-colors ${
                  on ? 'bg-brand-700 border-brand-700 text-white' : 'bg-white border-gray-300 text-gray-800 hover:bg-gray-50'
                }`}
              >
                <span className="mr-1.5 opacity-60" aria-hidden="true">{i + 1}</span>{consultaStageLabel(s)}
              </button>
            );
          })}
        </div>
        {lead.unitId && <p className="m-0 text-xs text-gray-600">Al cerrar la venta te preguntamos si marcar la unidad como vendida. Volver a una etapa anterior no la desmarca.</p>}
        {discarded && <p className="m-0 text-xs text-gray-600">Esta consulta está descartada. Recuperala para seguir trabajándola.</p>}
      </div>

      <div className="px-5 py-4 flex flex-col gap-5">
        <section aria-label="Seguimiento" className="flex flex-col gap-3">
          <h3 className="m-0 text-[13px] font-medium text-gray-700">Seguimiento</h3>
          <label className={labelClass}>
            <span className={labelText}>Responsable</span>
            <select value={lead.assignedTo ?? ''} disabled={busy === 'assignee'} onChange={(e) => changeAssignee(e.target.value)} className={field}>
              <option value="">Sin asignar</option>
              {lead.assignedTo && !members.some((m) => m.userId === lead.assignedTo) && <option value={lead.assignedTo}>Otra persona</option>}
              {members.map((m) => <option key={m.userId} value={m.userId}>{m.label}</option>)}
            </select>
          </label>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_160px] items-end">
            <label className={labelClass}>
              <span className={labelText}>Próximo paso</span>
              <input type="text" maxLength={200} value={step} disabled={busy === 'step'} onChange={(e) => setStep(e.target.value)} placeholder="Ej.: mandar planos y precios" className={field} />
            </label>
            <label className={labelClass}>
              <span className={labelText}>Para el</span>
              <input type="date" value={stepAt} disabled={busy === 'step'} onChange={(e) => setStepAt(e.target.value)} className={field} />
            </label>
          </div>
          <p className="m-0 text-xs text-gray-600">Con fecha, aparece en &quot;Para hacer&quot; del tablero ese día.</p>
          {stepDirty && (
            <div className="flex gap-2 flex-wrap">
              <button type="button" disabled={busy === 'step'} onClick={saveStep} className={btnMain}>{busy === 'step' ? 'Guardando…' : 'Guardar seguimiento'}<span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-amber-400" title="Cambios sin guardar" /></button>
              <button type="button" onClick={() => { setStep(lead.nextStep ?? ''); setStepAt(lead.nextStepAt ?? ''); }} className={btn}>Descartar cambios</button>
            </div>
          )}
        </section>

        <section aria-label="Actividad" className="flex flex-col gap-2">
          <h3 className="m-0 text-[13px] font-medium text-gray-700">Actividad</h3>
          {eventsError && <p role="alert" className="m-0 text-sm text-red-700">No se pudo cargar la actividad.</p>}
          {!events && !eventsError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}
          {/* Lo último arriba: lo que pasó, antes de escribir la nota. */}
          {events && events.length > 0 && (
            <ul className="m-0 p-0 list-none flex flex-col">
              {(allEvents ? events : events.slice(0, EVENTS_SHOWN)).map((e) => {
                const who = authorOf(e.user_id);
                return (
                  <li key={e.id} className="flex flex-col gap-0.5 py-2.5 border-b border-gray-100 last:border-b-0">
                    <span className="text-sm text-gray-900 break-words whitespace-pre-wrap">{e.body}</span>
                    <span className="flex items-center gap-2 flex-wrap text-xs text-gray-600">
                      {e.kind === 'nota' && <Badge>{KIND_LABEL.nota}</Badge>}
                      {fmtDay(e.created_at)}{who ? ` · ${who}` : ''}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {events && events.length > EVENTS_SHOWN && (
            <button type="button" onClick={() => setAllEvents((a) => !a)} className={`${linkBtn} self-start !px-0`}>
              {allEvents ? 'Ver menos' : `Ver ${events.length - EVENTS_SHOWN === 1 ? 'la anterior' : `las ${events.length - EVENTS_SHOWN} anteriores`}`}
            </button>
          )}
          <div className="flex flex-col gap-2 pt-1">
            <label className={labelClass}>
              <span className="sr-only">Nota</span>
              <textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Escribí una nota. Solo la ve tu equipo." className={`${field} !py-2.5 resize-y`} />
            </label>
            <div className="flex justify-end">
              <button type="button" disabled={busy === 'note' || !note.trim()} onClick={postNote} className={btn}>Guardar nota</button>
            </div>
          </div>
        </section>

        <section aria-label="Unidad" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-[13px] font-medium text-gray-700">Unidad</h3>
            {!pickingUnit && <button type="button" onClick={startUnit} className={linkBtn}>{lead.unitId ? 'Cambiar' : 'Elegir unidad'}</button>}
          </div>
          {!pickingUnit && <p className="m-0 text-sm text-gray-900">{lead.unitName || 'Consultó por el proyecto, sin unidad.'}</p>}
          {pickingUnit && (
            <div className="flex flex-col gap-2">
              <select aria-label="Unidad de la consulta" value={unitDraft} onChange={(e) => setUnitDraft(e.target.value)} disabled={!units} className={field}>
                <option value="">{units ? 'Sin unidad' : 'Cargando…'}</option>
                {(units ?? []).map((u) => <option key={u.id} value={u.id}>{unitLabel(u)}</option>)}
              </select>
              <div className="flex gap-2 flex-wrap">
                <button type="button" disabled={busy === 'unit' || !units} onClick={saveUnit} className={btnMain}>Guardar</button>
                <button type="button" onClick={() => setPickingUnit(false)} className={btn}>Cancelar</button>
              </div>
            </div>
          )}
        </section>

        <section aria-label="Datos de contacto" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-[13px] font-medium text-gray-700">Contacto</h3>
            {!editingContact && <button type="button" onClick={startContact} className={linkBtn}>Editar contacto</button>}
          </div>
          {!editingContact ? (
            <dl className="m-0 flex flex-col text-sm">
              {([['Nombre', lead.name], ['Mail', lead.email], ['Teléfono', lead.phone ? formatPhoneForDisplay(lead.phone) || lead.phone : null]] as const).map(([k, v]) => (
                <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 py-2 border-b border-gray-100 last:border-b-0">
                  <dt className="text-gray-600">{k}</dt>
                  <dd className="m-0 min-w-0 break-words text-gray-900">{v || '—'}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <div className="flex flex-col gap-2.5">
              <label className={labelClass}><span className={labelText}>Nombre</span><input type="text" maxLength={200} value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} className={field} /></label>
              <label className={labelClass}><span className={labelText}>Mail</span><input type="email" maxLength={254} value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} className={field} /></label>
              <label className={labelClass}><span className={labelText}>Teléfono</span><input type="tel" maxLength={40} value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className={field} /></label>
              {contactError && <p role="alert" className="m-0 text-sm text-red-700">{contactError}</p>}
              <div className="flex gap-2 flex-wrap">
                <button type="button" disabled={busy === 'contact'} onClick={saveContact} className={btnMain}>{busy === 'contact' ? 'Guardando…' : 'Guardar contacto'}</button>
                <button type="button" onClick={() => setEditingContact(false)} className={btn}>Cancelar</button>
              </div>
            </div>
          )}
        </section>

      </div>
    </>
  );
}

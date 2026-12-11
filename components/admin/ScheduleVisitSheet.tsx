'use client';

import { useEffect, useState } from 'react';
import { notifyLeadsChanged } from '@/lib/leads-events';
import Sheet from '@/components/admin/Sheet';
import { useToast } from '@/components/ui/ToastProvider';
import { btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import { dayKey } from '@/lib/visit-days';
import { fetchSalesTeam, type Assignee } from '@/components/admin/LeadFollowUp';

// "Agendar visita": desde Visitas, el Tablero o el detalle de una consulta.
// Elegir una consulta completa nombre, teléfono y unidad y fija el proyecto.
// POST /api/admin/empresa/visitas; los horarios salen de .../visitas/horarios
// (la agenda del bot si el proyecto la tiene, si no de 9 a 19 h cada 30 min).

export interface ScheduleLead {
  id: string;
  projectId: string;
  projectName?: string;
  name: string | null;
  phone: string | null;
  unitName: string | null;
}

interface Slot { time: string; taken: boolean }

const TZ = 'America/Argentina/Buenos_Aires';
const field = `${fieldClass} sm:!min-h-10`;
const labelClass = 'flex flex-col gap-1.5 min-w-0';
const labelText = 'text-[13px] font-medium text-gray-700';

export default function ScheduleVisitSheet(props: {
  open: boolean;
  projects: { id: string; name: string }[];
  /** Consulta ya elegida (desde el detalle de una consulta o "Elegir"). */
  lead?: ScheduleLead | null;
  defaultProjectId?: string;
  onClose: () => void;
  /** La visita quedó agendada: el que llama refresca su vista. */
  onScheduled: () => void;
}) {
  // Se monta de cero en cada apertura: el formulario no arrastra lo anterior.
  return <Form key={`${props.open}:${props.lead?.id ?? ''}`} {...props} />;
}

function Form({ open, projects, lead, defaultProjectId = '', onClose, onScheduled }: {
  open: boolean;
  projects: { id: string; name: string }[];
  lead?: ScheduleLead | null;
  defaultProjectId?: string;
  onClose: () => void;
  onScheduled: () => void;
}) {
  const toast = useToast();
  const [today] = useState(() => dayKey(new Date(), TZ));
  const [leads, setLeads] = useState<ScheduleLead[]>(lead ? [lead] : []);
  const [members, setMembers] = useState<Assignee[]>([]);
  const [leadId, setLeadId] = useState(lead?.id ?? '');
  const [projectId, setProjectId] = useState(lead?.projectId ?? defaultProjectId);
  const [name, setName] = useState(lead?.name ?? '');
  const [phone, setPhone] = useState(lead?.phone ?? '');
  const [unitName, setUnitName] = useState(lead?.unitName ?? '');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [assignedTo, setAssignedTo] = useState('');
  const [note, setNote] = useState('');
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slotTick, setSlotTick] = useState(0);
  const [errors, setErrors] = useState<Partial<Record<'projectId' | 'name' | 'date' | 'time', string>>>({});
  const [saving, setSaving] = useState(false);

  // Consultas sin visita para el selector y responsables posibles.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch('/api/admin/empresa/visitas/sin-visita')
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (cancelled || !body || !Array.isArray(body.leads)) return;
        setLeads((cur) => [...cur, ...(body.leads as ScheduleLead[]).filter((l) => !cur.some((c) => c.id === l.id))]);
      })
      .catch(() => {});
    // Equipo de la empresa con la que se trabaja (en soporte, la atendida).
    fetchSalesTeam().then((team) => { if (!cancelled) setMembers(team); });
    return () => { cancelled = true; };
  }, [open]);

  // Horarios del proyecto y el día.
  useEffect(() => {
    if (!open || !projectId || !date) return;
    let cancelled = false;
    fetch(`/api/admin/empresa/visitas/horarios?${new URLSearchParams({ project: projectId, date, minutes: String(minutes) })}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) { setSlots([]); toast(body.error ?? 'No se pudieron cargar los horarios.', 'error'); return; }
        setSlots(body.slots as Slot[]);
        setTime((t) => ((body.slots as Slot[]).some((s) => s.time === t && !s.taken) ? t : ''));
      })
      .catch(() => { if (!cancelled) { setSlots([]); toast('No se pudieron cargar los horarios.', 'error'); } });
    return () => { cancelled = true; };
  }, [open, projectId, date, minutes, slotTick, toast]);

  const pickLead = (id: string) => {
    setLeadId(id);
    const l = leads.find((x) => x.id === id);
    if (!l) { setUnitName(''); return; }
    setProjectId(l.projectId);
    setName(l.name ?? '');
    setPhone(l.phone ?? '');
    setUnitName(l.unitName ?? '');
    setSlots(null);
    setTime('');
  };
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? leads.find((l) => l.projectId === id)?.projectName ?? '';

  const submit = async () => {
    const next: typeof errors = {};
    if (!projectId) next.projectId = 'Elegí un proyecto.';
    if (!name.trim()) next.name = 'Poné el nombre.';
    if (!date) next.date = 'Elegí el día.';
    else if (!time) next.time = 'Elegí la hora.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const res = await fetch('/api/admin/empresa/visitas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId, leadId: leadId || undefined, name: name.trim(), phone: phone.trim() || undefined,
          date, time, minutes, assignedTo: assignedTo || undefined, note: note.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(body.error ?? 'No se pudo agendar la visita.', 'error');
        if (res.status === 409) setSlotTick((n) => n + 1);
        return;
      }
      toast('Visita agendada.');
      onScheduled();
      notifyLeadsChanged(); // el menú vuelve a pedir el número de "sin contactar"
    } catch {
      toast('No se pudo agendar la visita. Probá de nuevo en un rato.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const fixed = leadId !== '';
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Agendar visita"
      footer={
        <>
          <button type="button" onClick={onClose} className={`${btnSecondary} !min-h-[44px] sm:!min-h-10`}>Cancelar</button>
          <button type="button" disabled={saving} onClick={submit} className={`${btnPrimary} !min-h-[44px] sm:!min-h-10`}>{saving ? 'Agendando…' : 'Agendar'}</button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm text-gray-600">Elegí la consulta y el resto se completa.</p>
        <label className={labelClass}>
          <span className={labelText}>Consulta</span>
          <select value={leadId} onChange={(e) => pickLead(e.target.value)} className={field}>
            <option value="">Sin consulta (persona nueva)</option>
            {leads.map((l) => <option key={l.id} value={l.id}>{l.name || 'Sin nombre'} · {l.unitName || l.projectName || projectName(l.projectId) || 'General'}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          <span className={labelText}>Proyecto *</span>
          <select
            value={projectId} disabled={fixed} aria-invalid={errors.projectId ? true : undefined}
            onChange={(e) => { setProjectId(e.target.value); setSlots(null); setTime(''); }} className={`${field} disabled:bg-gray-50 disabled:text-gray-600`}
          >
            <option value="">Elegí un proyecto</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {errors.projectId && <span role="alert" className="text-xs text-red-700">{errors.projectId}</span>}
        </label>
        {unitName && (
          <div className="flex flex-col gap-1.5">
            <span className={labelText}>Unidad</span>
            <span className="text-sm text-gray-900">{unitName}</span>
          </div>
        )}
        <label className={labelClass}>
          <span className={labelText}>Nombre *</span>
          <input type="text" maxLength={120} value={name} aria-invalid={errors.name ? true : undefined} onChange={(e) => setName(e.target.value)} className={field} />
          {errors.name && <span role="alert" className="text-xs text-red-700">{errors.name}</span>}
        </label>
        <label className={labelClass}>
          <span className={labelText}>Teléfono</span>
          <input type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} className={field} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={labelClass}>
            <span className={labelText}>Día *</span>
            <input
              type="date" min={today} value={date} aria-invalid={errors.date ? true : undefined}
              onChange={(e) => { setDate(e.target.value); setSlots(null); setTime(''); }} className={field}
            />
            {errors.date && <span role="alert" className="text-xs text-red-700">{errors.date}</span>}
          </label>
          <label className={labelClass}>
            <span className={labelText}>Hora *</span>
            <select value={time} disabled={!slots || slots.length === 0} aria-invalid={errors.time ? true : undefined} onChange={(e) => setTime(e.target.value)} className={field}>
              <option value="">{!projectId || !date ? '—' : !slots ? 'Cargando…' : slots.length === 0 ? 'Sin horarios' : 'Elegí'}</option>
              {(slots ?? []).map((s) => <option key={s.time} value={s.time} disabled={s.taken}>{s.time}{s.taken ? ' (ocupado)' : ''}</option>)}
            </select>
            {errors.time && <span role="alert" className="text-xs text-red-700">{errors.time}</span>}
          </label>
        </div>
        <label className={labelClass}>
          <span className={labelText}>Duración</span>
          <select value={minutes} onChange={(e) => { setMinutes(Number(e.target.value)); setSlots(null); }} className={field}>
            <option value={30}>30 minutos</option>
            <option value={45}>45 minutos</option>
            <option value={60}>1 hora</option>
          </select>
        </label>
        <label className={labelClass}>
          <span className={labelText}>Quién acompaña</span>
          <select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} className={field}>
            <option value="">Sin asignar</option>
            {members.map((m) => <option key={m.userId} value={m.userId}>{m.label}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          <span className={labelText}>Nota para el equipo</span>
          <textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: viene con su pareja, quiere ver la cochera" className={`${field} !py-2.5 resize-y`} />
        </label>
      </div>
    </Sheet>
  );
}

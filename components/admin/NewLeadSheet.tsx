'use client';

import { useEffect, useState } from 'react';
import { notifyLeadsChanged } from '@/lib/leads-events';
import Sheet from '@/components/admin/Sheet';
import { useToast } from '@/components/ui/ToastProvider';
import { btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import { fetchProjectUnits, unitLabel, type ProjectUnit } from '@/components/admin/LeadFollowUp';

// "Cargar consulta": alta manual de una consulta (WhatsApp por fuera del bot,
// visita al local, llamada). POST /api/admin/empresa/consultas/nueva.

const field = `${fieldClass} sm:!min-h-10`;
const labelClass = 'flex flex-col gap-1.5 min-w-0';
const labelText = 'text-[13px] font-medium text-gray-700';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const empty = { projectId: '', name: '', phone: '', email: '', unitId: '', note: '' };

export default function NewLeadSheet({ open, projects, defaultProjectId = '', onClose, onCreated }: {
  open: boolean;
  projects: { id: string; name: string }[];
  defaultProjectId?: string;
  onClose: () => void;
  /** Id de la consulta creada. */
  onCreated: (id: string) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({ ...empty, projectId: defaultProjectId });
  const [errors, setErrors] = useState<Partial<Record<'projectId' | 'name' | 'email', string>>>({});
  const [units, setUnits] = useState<ProjectUnit[]>([]);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof empty, v: string) => setForm((f) => ({ ...f, [k]: v }));

  // Las unidades son las del proyecto elegido.
  useEffect(() => {
    if (!form.projectId) return;
    let cancelled = false;
    fetchProjectUnits(form.projectId)
      .then((list) => { if (!cancelled) setUnits(list); })
      .catch(() => { if (!cancelled) { setUnits([]); toast('No se pudieron cargar las unidades.', 'error'); } });
    return () => { cancelled = true; };
  }, [form.projectId, toast]);

  const submit = async () => {
    const next: typeof errors = {};
    if (!form.projectId) next.projectId = 'Elegí un proyecto.';
    if (!form.name.trim()) next.name = 'Poné el nombre.';
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) next.email = 'Revisá el mail.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const res = await fetch('/api/admin/empresa/consultas/nueva', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: form.projectId, name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim(), unitId: form.unitId, note: form.note.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { toast(body.error ?? 'No se pudo cargar la consulta.', 'error'); return; }
      toast('Consulta cargada.');
      setForm({ ...empty, projectId: form.projectId });
      onCreated(body.id as string);
      notifyLeadsChanged(); // el menú vuelve a pedir el número de "sin contactar"
    } catch {
      toast('No se pudo cargar la consulta. Probá de nuevo en un rato.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Cargar consulta"
      footer={
        <>
          <button type="button" onClick={onClose} className={`${btnSecondary} !min-h-[44px] sm:!min-h-10`}>Cancelar</button>
          <button type="button" disabled={saving} onClick={submit} className={`${btnPrimary} !min-h-[44px] sm:!min-h-10`}>{saving ? 'Cargando…' : 'Cargar consulta'}</button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm text-gray-600">Para anotar una consulta que no entró sola: una llamada, una visita al local, un mensaje por afuera.</p>
        <label className={labelClass}>
          <span className={labelText}>Proyecto *</span>
          <select
            value={form.projectId} aria-invalid={errors.projectId ? true : undefined}
            onChange={(e) => { set('projectId', e.target.value); set('unitId', ''); setUnits([]); }} className={field}
          >
            <option value="">Elegí un proyecto</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {errors.projectId && <span role="alert" className="text-xs text-red-700">{errors.projectId}</span>}
        </label>
        <label className={labelClass}>
          <span className={labelText}>Nombre *</span>
          <input type="text" maxLength={200} value={form.name} aria-invalid={errors.name ? true : undefined} onChange={(e) => set('name', e.target.value)} className={field} />
          {errors.name && <span role="alert" className="text-xs text-red-700">{errors.name}</span>}
        </label>
        <label className={labelClass}>
          <span className={labelText}>Teléfono</span>
          <input type="tel" maxLength={40} value={form.phone} onChange={(e) => set('phone', e.target.value)} className={field} />
        </label>
        <label className={labelClass}>
          <span className={labelText}>Mail</span>
          <input type="email" maxLength={254} value={form.email} aria-invalid={errors.email ? true : undefined} onChange={(e) => set('email', e.target.value)} className={field} />
          {errors.email && <span role="alert" className="text-xs text-red-700">{errors.email}</span>}
        </label>
        <label className={labelClass}>
          <span className={labelText}>Unidad</span>
          <select value={form.unitId} disabled={!form.projectId} onChange={(e) => set('unitId', e.target.value)} className={field}>
            <option value="">{form.projectId ? 'Sin unidad' : 'Elegí primero el proyecto'}</option>
            {units.map((u) => <option key={u.id} value={u.id}>{unitLabel(u)}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          <span className={labelText}>Nota</span>
          <textarea rows={3} maxLength={2000} value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="Qué pidió, de dónde vino. Solo la ve tu equipo." className={`${field} !py-2.5 resize-y`} />
        </label>
      </div>
    </Sheet>
  );
}

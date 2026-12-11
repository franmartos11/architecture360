'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { notifyLeadsChanged } from '@/lib/leads-events';
import { useToast } from '@/components/ui/ToastProvider';
import { Avatar, Badge, Card, SegmentedTabs, screenLeadClass, btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import { openProject } from '@/lib/open-project';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import LeadFollowUp, { UNSAVED_MESSAGE, type Assignee, type FollowUpLead } from '@/components/admin/LeadFollowUp';
import NewLeadSheet from '@/components/admin/NewLeadSheet';
import ScheduleVisitSheet from '@/components/admin/ScheduleVisitSheet';
import { LEAD_STAGES, LEAD_STAGE_LABELS, UNANSWERED_ALERT_DAYS, leadAgeDays, waLink, weekBounds, type LeadStage } from '@/lib/company-dashboard';
import { sourceLabel, sourceOrigin } from '@/lib/lead-sources';
import { consultasQuery } from '@/lib/consultas-query';
import { useNow, useStaleReload } from '@/lib/use-stale-reload';
import type { CompanyLead, ConsultasData } from '@/lib/company/consultas-data';

// Consultas de todos los proyectos de la empresa (administradores y gestores):
// bandeja a la izquierda y detalle a la derecha; debajo de `xl` el detalle ocupa
// toda la pantalla. La consulta abierta vive en la URL (?consulta=<id>).
// El servidor entrega la bandeja, el equipo y la consulta del link ya cargados
// (page.tsx); acá solo se vuelve a pedir al cambiar un filtro, después de cargar
// o descartar una consulta, o al volver con atrás/adelante a una página vieja
// (renderedAt). Un initialData nuevo no pisa nada.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md

type StageFilter = 'all' | 'descartadas' | LeadStage;
type Orden = 'viejas' | 'recientes';
export interface ConsultasFilters { stage: StageFilter; project: string; responsable: string; orden: Orden; q: string }
const DEFAULT_FILTERS: ConsultasFilters = { stage: 'all', project: '', responsable: '', orden: 'viejas', q: '' };

const FORBIDDEN = 'Esto es para administradores y gestores de la empresa.';
const AR_TZ = 'America/Argentina/Buenos_Aires';
const btn = `${btnSecondary} !min-h-[44px] sm:!min-h-10 !px-4`;
const btnMain = `${btnPrimary} !min-h-[44px] sm:!min-h-10 !px-4`;
const linkBtn = 'inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-semibold text-brand-700 hover:underline disabled:opacity-60';

const fmtDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-AR', { timeZone: 'UTC', day: 'numeric', month: 'short' });
// En hora Argentina, igual en el servidor (UTC) y en el navegador: si no, la hidratación no coincide.
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { timeZone: AR_TZ, day: 'numeric', month: 'short', year: 'numeric' });
const stageLabel = (s: string) => (LEAD_STAGE_LABELS as Record<string, string>)[s] ?? s;
const stageTone = (s: string) => (s === 'nuevo' ? 'new' : s === 'cerrado' ? 'ok' : 'neutral') as 'new' | 'ok' | 'neutral';

// Lo que se le pide a la API para unos filtros: el mismo armado que usa la página.
const queryKey = (f: { project: string; responsable: string; stage: StageFilter; q: string; orden: Orden }): string => consultasQuery(f).toString();

export default function ConsultasView({ initialData, initialTeam, initialLead = null, initialError = null, initialFilters = DEFAULT_FILTERS, renderedAt }: {
  initialData: ConsultasData | null;
  /** Administradores y gestores de la empresa (en modo soporte, la atendida). */
  initialTeam: Assignee[];
  /** La consulta de ?consulta= cuando no vino en la lista (descartada o filtrada); null si no existe. */
  initialLead?: CompanyLead | null;
  initialError?: string | null;
  /** Los filtros con los que el servidor armó initialData. */
  initialFilters?: ConsultasFilters;
  /** Cuándo armó el servidor la página (Date.now()): la antigüedad se cuenta con esa hora. */
  renderedAt?: number;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const dirtyRef = useRef(false);
  const onDirtyChange = useCallback((d: boolean) => { dirtyRef.current = d; }, []);
  const pathname = usePathname();
  const search = useSearchParams();
  const openId = search.get('consulta');

  const [stage, setStage] = useState<StageFilter>(initialFilters.stage);
  const [project, setProject] = useState(initialFilters.project);
  const [responsable, setResponsable] = useState(initialFilters.responsable); // '' todos, 'sin' sin asignar, o el userId
  const [orden, setOrden] = useState<Orden>(initialFilters.orden);
  const [text, setText] = useState(initialFilters.q);
  const [q, setQ] = useState(initialFilters.q); // el buscador, ya con la espera de 300 ms
  const [data, setData] = useState<ConsultasData | null>(initialData);
  const [loadError, setLoadError] = useState(initialError ?? '');
  // Qué bandeja está pintada: la que vino del servidor, y después el último pedido.
  const [loadedKey, setLoadedKey] = useState(() => `${queryKey(initialFilters)}#0`);
  const loadedRef = useRef(loadedKey);
  const [saving, setSaving] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const now = useNow(renderedAt);
  const [reloadTick, setReloadTick] = useState(0);
  useStaleReload(renderedAt, () => setReloadTick((t) => t + 1));
  // Responsables posibles: administradores y gestores de la empresa con la que se trabaja
  // (en modo soporte, la atendida); la API rechaza a otros. Vienen del servidor.
  const [members] = useState<Assignee[]>(initialTeam);
  const [newOpen, setNewOpen] = useState(false);
  // La consulta del link (?consulta=<id>) cuando no está en la lista: descartada o fuera de los filtros.
  // El servidor ya la buscó; si no la encontró, initialLead es null y se muestra "No encontramos esa consulta".
  const [extra, setExtra] = useState<{ id: string; lead: CompanyLead | null } | null>(() =>
    initialData && openId && !initialData.leads.some((l) => l.id === openId) ? { id: openId, lead: initialLead } : null,
  );
  const today = weekBounds(now).today; // hoy en Argentina, para marcar los pasos vencidos

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const key = queryKey({ project, responsable, stage, q, orden });
  const loading = loadedKey !== `${key}#${reloadTick}`;

  useEffect(() => {
    const loaded = `${key}#${reloadTick}`;
    if (loaded === loadedRef.current) return; // ya está pintada (la del servidor, o se volvió a un filtro ya cargado)
    let cancelled = false;
    fetch(`/api/admin/empresa/consultas?${key}`)
      .then(async (res) => {
        if (res.status === 401) { window.location.href = '/admin/login'; return; }
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.status === 403) { setLoadError(FORBIDDEN); setData(null); return; }
        if (!res.ok) { setLoadError(body.error ?? 'No se pudieron cargar las consultas.'); return; }
        setData(body);
        setLoadError('');
      })
      .catch(() => { if (!cancelled) setLoadError('No se pudieron cargar las consultas. Probá de nuevo en un rato.'); })
      .finally(() => { if (!cancelled) { loadedRef.current = loaded; setLoadedKey(loaded); } });
    return () => { cancelled = true; };
  }, [key, reloadTick]);

  const hrefFor = (id: string | null) => {
    const p = new URLSearchParams(search.toString());
    if (id) p.set('consulta', id); else p.delete('consulta');
    const qs = p.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  // Solo cambia ?consulta=: con el history nativo (Next lo sincroniza con useSearchParams)
  // no se vuelve a armar la página en el servidor, que recargaría la bandeja entera.
  const go = (id: string | null) => window.history.pushState(null, '', hrefFor(id));
  // Abrir "Cargar consulta" con algo sin guardar también pregunta antes.
  const openNew = async () => {
    if (dirtyRef.current && !(await confirm({ message: UNSAVED_MESSAGE, confirmLabel: 'Descartar cambios', cancelLabel: 'Seguir editando', danger: true }))) return;
    setNewOpen(true);
  };
  // Cambiar de consulta o volver con algo sin guardar pregunta antes.
  const select = async (id: string | null) => {
    if (dirtyRef.current && !(await confirm({ message: UNSAVED_MESSAGE, confirmLabel: 'Descartar cambios', cancelLabel: 'Seguir editando', danger: true }))) return;
    dirtyRef.current = false;
    go(id);
  };

  // Optimista: se cambia la etapa y los conteos ya; si falla, vuelve como estaba.
  const changeStatus = async (lead: CompanyLead, status: string): Promise<boolean> => {
    if (status === lead.status || saving === lead.id) return false;
    const previous = lead.status;
    const apply = (from: string, to: string) => setData((d) => {
      if (!d) return d;
      const counts = { ...d.counts };
      if (from in counts) counts[from as LeadStage] = Math.max(0, counts[from as LeadStage] - 1);
      if (to in counts) counts[to as LeadStage] += 1;
      return { ...d, counts, leads: d.leads.map((l) => (l.id === lead.id ? { ...l, status: to } : l)) };
    });
    apply(previous, status);
    patchExtra(lead.id, { status });
    setSaving(lead.id);
    try {
      const res = await fetch(`/api/admin/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(String(res.status));
      notifyLeadsChanged(); // el menú vuelve a pedir el número de "sin contactar"
      return true;
    } catch {
      apply(status, previous);
      patchExtra(lead.id, { status: previous });
      toast('No se pudo cambiar la etapa.', 'error');
      return false;
    } finally {
      setSaving(null);
    }
  };

  const patchExtra = (id: string, patch: Partial<CompanyLead>) =>
    setExtra((e) => (e && e.id === id && e.lead ? { ...e, lead: { ...e.lead, ...patch } } : e));
  // Lo que devolvió el servidor al guardar seguimiento/contacto/unidad.
  const updateLead = (id: string, patch: Partial<FollowUpLead>) => {
    setData((d) => (d ? { ...d, leads: d.leads.map((l) => (l.id === id ? { ...l, ...patch } : l)) } : d));
    patchExtra(id, patch);
  };

  const open = async (lead: CompanyLead) => {
    setOpening(lead.id);
    try {
      await openProject(lead.projectId, `/admin/leads?tab=tablero&lead=${lead.id}`);
    } catch {
      setOpening(null);
      toast('No se pudo entrar a ese proyecto.', 'error');
    }
  };

  const leads = data?.leads ?? [];
  const ready = data !== null && !loading;
  const inList = openId ? leads.find((l) => l.id === openId) : undefined;
  const extraForId = openId && extra?.id === openId ? extra : null;
  const current = inList ?? extraForId?.lead ?? undefined;
  const hasId = openId !== null;
  // Hay que buscarla aparte: no vino en la lista (descartada o filtrada).
  const needsExtra = ready && openId !== null && !inList;
  const extraLoading = needsExtra && !extraForId;

  useEffect(() => {
    if (!needsExtra || !openId || extraForId) return;
    let cancelled = false;
    fetch(`/api/admin/empresa/consultas?id=${encodeURIComponent(openId)}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!cancelled) setExtra({ id: openId, lead: res.ok && body.lead ? (body.lead as CompanyLead) : null });
      })
      .catch(() => { if (!cancelled) setExtra({ id: openId, lead: null }); });
    return () => { cancelled = true; };
  }, [needsExtra, openId, extraForId]);

  return (
    <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]">
      <main className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-7 flex flex-col gap-5">
        <div className={`${hasId ? 'max-xl:hidden ' : ''}flex items-center justify-between gap-x-4 gap-y-3 flex-wrap`}>
          <div className="flex flex-col gap-1">
            <h1 className="sr-only">Consultas</h1>
            {data && <p className={screenLeadClass}>{data.counts.nuevo === 0 ? 'Todas respondidas' : `${data.counts.nuevo.toLocaleString('es-AR')} sin responder`}</p>}
          </div>
          {data && data.projects.length > 0 && <button type="button" onClick={openNew} className={btnMain}>Cargar consulta</button>}
        </div>

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && (
          <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)] items-start">
            <section aria-label="Bandeja de consultas" className={`${hasId ? 'max-xl:hidden ' : ''}min-w-0 xl:sticky xl:top-[calc(var(--app-bar-h)+16px)]`}>
              <Card padded={false} className="overflow-hidden">
                <div className="p-3 flex flex-col gap-2.5 border-b border-gray-100">
                  <SegmentedTabs<StageFilter>
                    label="Etapa"
                    value={stage}
                    onChange={setStage}
                    options={[
                      { value: 'all', label: `Todas ${data.counts.all}` },
                      ...LEAD_STAGES.map((s) => ({ value: s as StageFilter, label: `${LEAD_STAGE_LABELS[s]} ${data.counts[s]}` })),
                      { value: 'descartadas', label: `Descartadas ${data.counts.descartadas}` },
                    ]}
                  />
                  <input
                    type="search" aria-label="Buscar" placeholder="Buscar por nombre, mail o teléfono"
                    value={text} onChange={(e) => setText(e.target.value)} className={fieldClass}
                  />
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                    <select aria-label="Proyecto" value={project} onChange={(e) => setProject(e.target.value)} className={fieldClass}>
                      <option value="">Todos los proyectos</option>
                      {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <select aria-label="Responsable" value={responsable} onChange={(e) => setResponsable(e.target.value)} className={fieldClass}>
                      <option value="">Todos los responsables</option>
                      <option value="sin">Sin asignar</option>
                      {members.map((m) => <option key={m.userId} value={m.userId}>{m.label}</option>)}
                    </select>
                  </div>
                </div>
                <div className="px-4 py-2 flex items-center justify-between gap-2 border-b border-gray-100 text-xs text-gray-600">
                  <span>{leads.length.toLocaleString('es-AR')} {leads.length === 1 ? 'consulta' : 'consultas'}</span>
                  <select
                    aria-label="Orden" value={orden} onChange={(e) => setOrden(e.target.value as Orden)}
                    className="min-h-[44px] sm:min-h-8 rounded-md border-0 bg-transparent text-xs text-gray-700 cursor-pointer"
                  >
                    <option value="viejas">Más viejas primero</option>
                    <option value="recientes">Más recientes primero</option>
                  </select>
                </div>
                {data.truncated && (
                  <p className="m-0 px-4 py-2.5 border-b border-amber-200 bg-amber-50 text-xs text-amber-900">
                    Mostrando las 300 consultas más recientes. Usá los filtros o el buscador para encontrar las más antiguas.
                  </p>
                )}
                <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
                  {leads.length === 0 ? (
                    <p className="m-0 p-4 text-sm text-gray-600">No hay consultas para estos filtros.</p>
                  ) : (
                    <ul className="m-0 p-0 list-none flex flex-col">
                      {leads.map((l) => {
                        const on = l.id === openId;
                        const age = leadAgeDays(l.createdAt, now);
                        const src = sourceLabel(l.source);
                        const stale = stage !== 'all' && stage !== 'descartadas' && l.status !== stage; // saldrá de la lista al actualizar
                        return (
                          <li key={l.id} className={`border-t border-gray-100 first:border-t-0${stale ? ' opacity-60' : ''}`}>
                            <a
                              href={hrefFor(l.id)}
                              onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); select(l.id); } }}
                              aria-current={on ? 'true' : undefined}
                              className={`flex gap-3 px-4 py-3.5 min-h-[44px] hover:bg-gray-50 ${on ? 'bg-gray-100 shadow-[inset_3px_0_0_var(--color-brand-700)]' : ''}`}
                            >
                              <Avatar name={l.name} email={l.email} tone={l.status === 'nuevo' ? 'amber' : 'gray'} />
                              <span className="min-w-0 flex-1 flex flex-col gap-0.5">
                                <span className="flex justify-between gap-2">
                                  <span className="text-sm font-semibold text-gray-900 truncate">{l.name || 'Sin nombre'}</span>
                                  <span className={`text-xs tabular-nums shrink-0 ${l.status === 'nuevo' && age >= UNANSWERED_ALERT_DAYS ? 'text-red-700 font-medium' : 'text-gray-600'}`}>{age} d</span>
                                </span>
                                <span className="text-[13px] text-gray-600 truncate">{l.projectName}{l.unitName ? ` · ${l.unitName}` : ''}</span>
                                {l.nextStep || l.nextStepAt ? (
                                  <span className="text-[13px] text-gray-700 truncate">
                                    {l.nextStep ?? 'Próximo paso'}
                                    {l.nextStepAt && <span className={l.nextStepAt < today ? 'text-red-700 font-medium' : 'text-gray-600'}> · {fmtDay(l.nextStepAt)}</span>}
                                  </span>
                                ) : null}
                                <span className="flex gap-1.5 mt-1 flex-wrap">
                                  <Badge tone={stageTone(l.status)}>{stageLabel(l.status)}</Badge>
                                  {src && <Badge>{src}</Badge>}
                                </span>
                              </span>
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </Card>
            </section>

            <div className={`${hasId ? '' : 'max-xl:hidden '}min-w-0`}>
              {!hasId && <Card><p className="m-0 text-sm text-gray-600">Elegí una consulta de la bandeja para ver el detalle.</p></Card>}
              {hasId && !current && (!ready || extraLoading) && <p className="m-0 text-sm text-gray-600">Cargando…</p>}
              {hasId && !current && ready && !extraLoading && (
                <Card>
                  <p className="m-0 text-base font-semibold text-gray-900">No encontramos esa consulta</p>
                  <p className="m-0 mt-1 text-sm text-gray-600">Puede que ya no exista o que el link esté mal.</p>
                  <button type="button" onClick={() => select(null)} className={`${linkBtn} mt-2 !px-0`}>← Volver a Consultas</button>
                </Card>
              )}
              {current && (
                <Detail
                  key={current.id} lead={current} now={now} discarded={current.discardedAt !== null} members={members} projects={data?.projects ?? []}
                  saving={saving === current.id} opening={opening === current.id} anyOpening={opening !== null}
                  onBack={() => select(null)} onStage={(s) => changeStatus(current, s)} onOpen={() => open(current)}
                  onUpdated={(patch) => updateLead(current.id, patch)}
                  onDiscardChange={() => { dirtyRef.current = false; setExtra(null); setReloadTick((t) => t + 1); go(null); }}
                  onDirtyChange={onDirtyChange}
                />
              )}
            </div>
          </div>
        )}
      </main>
      {data && (
        <NewLeadSheet
          open={newOpen} projects={data.projects} defaultProjectId={project}
          onClose={() => setNewOpen(false)}
          onCreated={(id) => {
            setNewOpen(false);
            // La consulta nueva entra en "Nuevo": se muestran todas para que aparezca en la lista.
            setStage('all');
            setReloadTick((t) => t + 1);
            dirtyRef.current = false;
            go(id);
          }}
        />
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 py-2 border-b border-gray-100 last:border-b-0 text-sm">
      <span className="text-gray-600">{label}</span>
      <span className="min-w-0 break-words text-gray-900">{children}</span>
    </div>
  );
}

function Detail({ lead, now, discarded, members, projects, saving, opening, anyOpening, onBack, onStage, onOpen, onUpdated, onDiscardChange, onDirtyChange }: {
  lead: CompanyLead; now: Date; discarded: boolean; members: Assignee[]; projects: { id: string; name: string }[]; saving: boolean; opening: boolean; anyOpening: boolean;
  onBack: () => void; onStage: (s: string) => Promise<boolean>; onOpen: () => void;
  onUpdated: (patch: Partial<FollowUpLead>) => void; onDiscardChange: (discarded: boolean) => void; onDirtyChange: (dirty: boolean) => void;
}) {
  const [scheduling, setScheduling] = useState(false);
  const [activityTick, setActivityTick] = useState(0);
  const onSchedule = () => setScheduling(true);
  const wa = waLink(lead.phone);
  const age = leadAgeDays(lead.createdAt, now);
  const src = sourceLabel(lead.source);
  const subtitle = [
    lead.unitName ? `Consultó por la unidad ${lead.unitName}` : 'Consultó por el proyecto',
    sourceOrigin(lead.source),
  ].filter(Boolean).join(' ') + ` · ${fmtDate(lead.createdAt)}`;

  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={onBack} className={`${linkBtn} xl:hidden self-start !px-0`}>← Volver a Consultas</button>
      <Card padded={false} className="overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-wrap items-start gap-3.5">
          <Avatar name={lead.name} email={lead.email} tone={lead.status === 'nuevo' ? 'amber' : 'gray'} size={40} />
          <div className="flex-1 min-w-[200px] flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="m-0 text-lg font-semibold text-gray-900 break-words">{lead.name || 'Sin nombre'}</h2>
              <Badge tone={stageTone(lead.status)}>{stageLabel(lead.status)}</Badge>
              {lead.status === 'nuevo' && age >= UNANSWERED_ALERT_DAYS && <Badge tone="danger" dot>{age} días sin responder</Badge>}
            </div>
            <span className="text-[13px] text-gray-600">{subtitle}</span>
          </div>
          <div className="flex gap-2 flex-wrap max-sm:w-full [&>*]:max-sm:flex-1">
            {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={btnMain}>WhatsApp</a>}
            {lead.phone && <a href={`tel:${lead.phone}`} className={btn}>Llamar</a>}
            {!discarded && <button type="button" onClick={onSchedule} className={btn}>Agendar visita</button>}
            {lead.email && <a href={`mailto:${lead.email}`} className={btn}>Escribir mail</a>}
            <button type="button" disabled={anyOpening} onClick={onOpen} className={btn}>{opening ? 'Abriendo…' : 'Abrir proyecto'}</button>
          </div>
        </div>

        <section aria-label="Interés" className="px-5 py-4 border-b border-gray-100">
          <h3 className="m-0 mb-1.5 text-[13px] font-medium text-gray-700">Interés</h3>
          <Row label="Proyecto">{lead.projectName || '—'}</Row>
          <Row label="Origen">{src ?? '—'}</Row>
          <Row label="Fecha">{fmtDate(lead.createdAt)}</Row>
        </section>

        <LeadFollowUp
          lead={lead} discarded={discarded} members={members} stageSaving={saving}
          onStage={onStage} onUpdated={onUpdated} onDiscardChange={onDiscardChange} onDirtyChange={onDirtyChange}
          activityTick={activityTick}
        />
      </Card>
      <ScheduleVisitSheet
        open={scheduling} projects={projects}
        lead={{ id: lead.id, projectId: lead.projectId, projectName: lead.projectName, name: lead.name, phone: lead.phone, unitName: lead.unitName }}
        onClose={() => setScheduling(false)}
        onScheduled={() => { setScheduling(false); setActivityTick((n) => n + 1); }}
      />
    </div>
  );
}

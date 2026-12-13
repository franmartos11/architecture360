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
import { ChevronDown, ChevronRight, ChevronUp, MoreHorizontal, SlidersHorizontal, UserRound } from 'lucide-react';
import Popover, { MenuItem } from '@/components/ui/Popover';
import { LEAD_STAGES, SIN_RESPONDER, UNANSWERED_ALERT_DAYS, consultaStageLabel, consultaStageTab, leadAgeDays, waLink, weekBounds, type LeadStage } from '@/lib/company-dashboard';
import { sourceLabel, sourceOrigin } from '@/lib/lead-sources';
import { marcaIdioma } from '@/lib/lead-locale';
import { leadDisplayName, messagePreview, whatsappGreeting, withWhatsappText } from '@/lib/lead-display';
import LeadConversation from '@/components/admin/LeadConversation';
import { filasCalificacion } from '@/lib/whatsapp-bot/calificacion';
import { consultasQuery } from '@/lib/consultas-query';
import { useNow, useStaleReload } from '@/lib/use-stale-reload';
import { useLeadArrivals, useTitleCount } from '@/lib/use-lead-arrivals';
import type { CompanyLead, ConsultasData, ConsultasPage, Paso } from '@/lib/company/consultas-data';

// Consultas de todos los proyectos de la empresa (administradores y gestores):
// bandeja a la izquierda y detalle a la derecha; debajo de `xl` el detalle ocupa
// toda la pantalla. La consulta abierta vive en la URL (?consulta=<id>).
// La bandeja llega de a 50 (la API pagina por cursor): al acercarse al final se
// pide la siguiente página y se agrega abajo; en escritorio la lista tiene scroll propio.
// Con la consulta abierta, j/k (o las flechas del detalle) pasan a la siguiente/anterior.
// "Seleccionar" permite asignar, descartar o recuperar varias a la vez (de a una
// por la misma ruta del detalle: valida el responsable y deja el historial).
// El servidor entrega la bandeja, el equipo y la consulta del link ya cargados
// (page.tsx); acá solo se vuelve a pedir al cambiar un filtro, después de cargar
// o descartar una consulta, o al volver con atrás/adelante a una página vieja
// (renderedAt). Un initialData nuevo no pisa nada.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md

type StageFilter = 'all' | 'descartadas' | LeadStage;
// '' = el de la pestaña: sin responder, la más vieja primero; el resto, la más reciente.
type Orden = '' | 'viejas' | 'recientes';
// paso: acceso rápido por el próximo paso ('' ninguno, vencido o para hoy).
export interface ConsultasFilters { stage: StageFilter; project: string; responsable: string; orden: Orden; q: string; paso: '' | Paso }
const DEFAULT_FILTERS: ConsultasFilters = { stage: 'all', project: '', responsable: '', orden: '', q: '', paso: '' };
const PASO_LABEL: Record<Paso, string> = { vencido: 'Paso vencido', hoy: 'Para hoy' };
// Los accesos que se muestran: el elegido, los que tienen alguna, o los dos si no se pudieron contar.
const PASOS_VISIBLES = (pasos: Record<Paso, number> | null, elegido: '' | Paso): Paso[] =>
  (['vencido', 'hoy'] as const).filter((p) => p === elegido || !pasos || pasos[p] > 0);
const ordenDe = (orden: Orden, stage: StageFilter): 'viejas' | 'recientes' => orden || (stage === 'nuevo' ? 'viejas' : 'recientes');

const FORBIDDEN = 'Esto es para administradores y gestores de la empresa.';
const AR_TZ = 'America/Argentina/Buenos_Aires';
const btn = `${btnSecondary} !min-h-[44px] sm:!min-h-10 !px-4`;
const btnMain = `${btnPrimary} !min-h-[44px] sm:!min-h-10 !px-4`;
const linkBtn = 'inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-semibold text-brand-700 hover:underline disabled:opacity-60';

const fmtDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-AR', { timeZone: 'UTC', day: 'numeric', month: 'short' });
// En hora Argentina, igual en el servidor (UTC) y en el navegador: si no, la hidratación no coincide.
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { timeZone: AR_TZ, day: 'numeric', month: 'short', year: 'numeric' });
// Cuánto hace que llegó: "hoy", "ayer", "hace 5 d".
const ageText = (days: number) => (days <= 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} d`);
// Etapas en las que alguien ya la está trabajando: ahí importa el próximo paso.
const WORKING = new Set(['contactado', 'negociacion']);
const stageTone = (s: string) => (s === 'nuevo' ? 'new' : s === 'cerrado' ? 'ok' : 'neutral') as 'new' | 'ok' | 'neutral';

// Pestaña de etapa: el nombre y cuántas hay; las que están en 0, atenuadas.
const tabLabel = (name: string, n: number) => (
  <span className={n === 0 ? 'opacity-60' : undefined}>
    {name} <span className="tabular-nums">{n.toLocaleString('es-AR')}</span>
  </span>
);

// Lo que se le pide a la API para unos filtros: el mismo armado que usa la página.
const queryKey = (f: { project: string; responsable: string; stage: StageFilter; q: string; orden: Orden; paso: '' | Paso }): string => consultasQuery(f).toString();

export default function ConsultasView({ initialData, initialTeam, initialLead = null, initialError = null, initialFilters = DEFAULT_FILTERS, renderedAt, meId = null }: {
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
  /** Quién mira: para "Mías" (solo si es del equipo; en modo soporte no lo es). */
  meId?: string | null;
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
  const [paso, setPaso] = useState<'' | Paso>(initialFilters.paso);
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
  // Proyecto y responsable van plegados detrás de "Filtros"; abiertos si ya vienen puestos.
  const [filtersOpen, setFiltersOpen] = useState(!!(initialFilters.project || initialFilters.responsable));
  // La página siguiente de la bandeja: pidiéndose, o falló (se reintenta a mano).
  const [more, setMore] = useState<'idle' | 'loading' | 'error'>('idle');
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // Selección para acciones sobre varias: vale para la bandeja con la que se armó (cambiar un filtro la vacía).
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<{ key: string; ids: Set<string> }>({ key: '', ids: new Set() });
  const [bulkBusy, setBulkBusy] = useState(false);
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

  const key = queryKey({ project, responsable, stage, q, orden, paso });
  const loading = loadedKey !== `${key}#${reloadTick}`;

  useEffect(() => {
    const loaded = `${key}#${reloadTick}`;
    if (loaded === loadedRef.current) return; // ya está pintada (la del servidor, o se volvió a un filtro ya cargado)
    let cancelled = false;
    fetch(`/api/admin/empresa/consultas${key ? `?${key}` : ''}`)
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
      .finally(() => {
        if (cancelled) return;
        loadedRef.current = loaded;
        setLoadedKey(loaded);
        setMore('idle');
        listRef.current?.scrollTo?.({ top: 0 }); // otra bandeja: arranca de arriba
      });
    return () => { cancelled = true; };
  }, [key, reloadTick]);

  // Página siguiente: se agrega abajo, sin repetir. Si mientras tanto cambió el filtro, se tira.
  const nextCursor = data?.nextCursor ?? null;
  const loadMore = useCallback(async () => {
    if (!nextCursor || more === 'loading' || loading) return;
    const painted = loadedRef.current;
    setMore('loading');
    let failed = false;
    try {
      const params = new URLSearchParams(key);
      params.set('cursor', nextCursor);
      const res = await fetch(`/api/admin/empresa/consultas?${params}`);
      if (res.status === 401) { window.location.href = '/admin/login'; return; }
      if (!res.ok) throw new Error(String(res.status));
      const page = (await res.json()) as ConsultasPage;
      if (loadedRef.current !== painted) return;
      // Los conteos no vienen en la página siguiente: quedan los de la bandeja.
      setData((d) => {
        if (!d) return d;
        const have = new Set(d.leads.map((l) => l.id));
        return { ...d, nextCursor: page.nextCursor, leads: [...d.leads, ...page.leads.filter((l) => !have.has(l.id))] };
      });
    } catch {
      failed = true;
    } finally {
      setMore(failed ? 'error' : 'idle');
    }
  }, [nextCursor, more, loading, key]);

  // Al acercarse al final de la lista (con scroll propio o el de la página), la página siguiente.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !nextCursor || more !== 'idle' || loading || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) loadMore(); }, { rootMargin: '0px 0px 400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [nextCursor, more, loading, loadMore]);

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
    const apply = (from: string, to: string) => moveStages([{ id: lead.id, from, to }]);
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

  // Cambios de etapa en la lista: la etapa de cada una, los conteos de las pestañas y el título.
  const moveStages = (moves: { id: string; from: string; to: string }[]) => setData((d) => {
    if (!d) return d;
    const counts = { ...d.counts };
    let sinResponder = d.sinResponder;
    for (const { from, to } of moves) {
      if (from === to) continue;
      if ((LEAD_STAGES as readonly string[]).includes(from)) counts[from as LeadStage] = Math.max(0, counts[from as LeadStage] - 1);
      if ((LEAD_STAGES as readonly string[]).includes(to)) counts[to as LeadStage] += 1;
      sinResponder = Math.max(0, sinResponder + (to === 'nuevo' ? 1 : 0) - (from === 'nuevo' ? 1 : 0));
    }
    const toOf = new Map(moves.map((m) => [m.id, m.to]));
    return { ...d, counts, sinResponder, leads: d.leads.map((l) => (toOf.has(l.id) ? { ...l, status: toOf.get(l.id) as string } : l)) };
  });

  const patchExtra = (id: string, patch: Partial<CompanyLead>) =>
    setExtra((e) => (e && e.id === id && e.lead ? { ...e, lead: { ...e.lead, ...patch } } : e));
  // Lo que devolvió el servidor al guardar seguimiento/contacto/unidad.
  const updateLead = (id: string, patch: Partial<FollowUpLead>) => {
    setData((d) => (d ? { ...d, leads: d.leads.map((l) => (l.id === id ? { ...l, ...patch } : l)) } : d));
    patchExtra(id, patch);
  };

  // Descartar o recuperar saca la consulta de la lista que se ve (activas o descartadas)
  // y corrige los conteos ahí mismo, sin volver a pedir la bandeja (no se pierden las
  // páginas ya cargadas). Si no estaba en la lista (vino por link), se vuelve a pedir.
  const removeDiscarded = (gone: CompanyLead[], nowDiscarded: boolean) => {
    const ids = new Set(gone.map((l) => l.id));
    setData((d) => {
      if (!d) return d;
      const step = nowDiscarded ? -1 : 1;
      const counts = { ...d.counts };
      let sinResponder = d.sinResponder;
      for (const l of gone) {
        if (l.status === 'nuevo') sinResponder = Math.max(0, sinResponder + step);
        counts.all = Math.max(0, counts.all + step);
        counts.descartadas = Math.max(0, counts.descartadas - step);
        if ((LEAD_STAGES as readonly string[]).includes(l.status)) counts[l.status as LeadStage] = Math.max(0, counts[l.status as LeadStage] + step);
      }
      return { ...d, counts, sinResponder, leads: d.leads.filter((l) => !ids.has(l.id)) };
    });
  };
  const discardChanged = (lead: CompanyLead, nowDiscarded: boolean) => {
    dirtyRef.current = false;
    if (data?.leads.some((l) => l.id === lead.id)) removeDiscarded([lead], nowDiscarded);
    else setReloadTick((t) => t + 1);
    setExtra(null);
    go(null);
  };

  const open = async (lead: CompanyLead, path = `/admin/leads?tab=tablero&lead=${lead.id}`) => {
    setOpening(lead.id);
    try {
      await openProject(lead.projectId, path);
    } catch {
      setOpening(null);
      toast('No se pudo entrar a ese proyecto.', 'error');
    }
  };

  const leads = data?.leads ?? [];
  // Las que llegaron después de armar la bandeja (en el proyecto elegido, o en todos): aviso para traerlas.
  const nuevas = useLeadArrivals(data?.at ? `/api/admin/empresa/consultas?nuevas_desde=${encodeURIComponent(data.at)}${project ? `&project=${encodeURIComponent(project)}` : ''}` : null);
  useTitleCount(nuevas);
  // Cuántas hay en la pestaña elegida (con proyecto, responsable y búsqueda): para "50 de 312".
  const total = data ? (stage === 'all' ? data.counts.all : data.counts[stage]) : 0;
  // "Mías" va aparte, a la vista: no cuenta como filtro de "Filtros".
  const canMine = !!meId && members.some((m) => m.userId === meId);
  const mine = canMine && responsable === meId;
  const activeFilters = (project ? 1 : 0) + (responsable && !mine ? 1 : 0);
  const memberLabel = (id: string | null) => (id ? members.find((m) => m.userId === id)?.label ?? 'Otra persona' : null);

  // Selección: solo las que siguen en la lista.
  const selIds = sel.key === key ? sel.ids : new Set<string>();
  const chosen = leads.filter((l) => selIds.has(l.id));
  const setChosen = (ids: Set<string>) => setSel({ key, ids });
  const toggle = (id: string) => { const next = new Set(selIds); if (next.has(id)) next.delete(id); else next.add(id); setChosen(next); };
  const stopSelecting = () => { setSelecting(false); setChosen(new Set()); };

  // De a cuatro a la vez, por la misma ruta que usa el detalle. Devuelve las que salieron bien.
  const patchMany = async (list: CompanyLead[], body: Record<string, unknown>): Promise<CompanyLead[]> => {
    const ok: CompanyLead[] = [];
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(4, list.length) }, async () => {
      while (i < list.length) {
        const l = list[i++];
        try {
          const res = await fetch(`/api/admin/leads/${l.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          if (res.ok) ok.push(l);
        } catch { /* cuenta como fallida */ }
      }
    }));
    return ok;
  };
  const finishBulk = (list: CompanyLead[], ok: CompanyLead[], done: string) => {
    const failed = list.length - ok.length;
    if (ok.length > 0) {
      toast(`${ok.length === 1 ? '1 consulta' : `${ok.length} consultas`} ${done}.`);
      notifyLeadsChanged();
    }
    if (failed > 0) toast(`No se ${failed === 1 ? 'pudo actualizar 1 consulta' : `pudieron actualizar ${failed} consultas`}.`, 'error');
    // Quedan elegidas las que fallaron, para reintentar.
    const okIds = new Set(ok.map((l) => l.id));
    const left = new Set(list.filter((l) => !okIds.has(l.id)).map((l) => l.id));
    if (left.size === 0) setSelecting(false);
    setChosen(left);
  };
  const bulkAssign = async (value: string) => {
    const list = chosen;
    if (!value || list.length === 0 || bulkBusy) return;
    const assignedTo = value === 'sin' ? null : value;
    setBulkBusy(true);
    const ok = await patchMany(list, { assignedTo });
    for (const l of ok) updateLead(l.id, { assignedTo });
    setBulkBusy(false);
    finishBulk(list, ok, assignedTo ? `asignada${ok.length === 1 ? '' : 's'} a ${memberLabel(assignedTo)}` : `sin responsable`);
  };
  // Cambiar la etapa de varias (las que ya están en esa etapa no se tocan). A "Venta cerrada"
  // no pregunta por la unidad vendida, como el detalle: eso queda para hacerlo de a una.
  const bulkStage = async (to: string) => {
    const list = chosen.filter((l) => l.status !== to);
    if (!to || chosen.length === 0 || bulkBusy) return;
    if (list.length === 0) { toast(`Ya ${chosen.length === 1 ? 'está' : 'están'} en ${consultaStageLabel(to)}.`); return; }
    setBulkBusy(true);
    const ok = await patchMany(list, { status: to });
    moveStages(ok.map((l) => ({ id: l.id, from: l.status, to })));
    for (const l of ok) patchExtra(l.id, { status: to });
    setBulkBusy(false);
    finishBulk(list, ok, `en ${consultaStageLabel(to)}`);
  };
  const bulkDiscard = async () => {
    const list = chosen;
    if (list.length === 0 || bulkBusy) return;
    const recover = stage === 'descartadas';
    const n = list.length === 1 ? '1 consulta' : `${list.length} consultas`;
    if (!recover && !(await confirm({ title: `Descartar ${n}`, message: 'Salen de la bandeja y de los conteos. Podés recuperarlas desde Descartadas.', confirmLabel: 'Descartar', cancelLabel: 'Cancelar', danger: true }))) return;
    setBulkBusy(true);
    const ok = await patchMany(list, { discarded: !recover });
    removeDiscarded(ok, !recover);
    if (openId && ok.some((l) => l.id === openId)) { dirtyRef.current = false; go(null); }
    setBulkBusy(false);
    finishBulk(list, ok, recover ? (ok.length === 1 ? 'recuperada' : 'recuperadas') : (ok.length === 1 ? 'descartada' : 'descartadas'));
  };

  // Anterior / siguiente de la lista cargada (j/k o las flechas del detalle); al final, pide la página siguiente.
  const index = openId ? leads.findIndex((l) => l.id === openId) : -1;
  const goStep = (dir: 1 | -1) => {
    if (leads.length === 0) return;
    if (index < 0) { if (dir === 1) select(leads[0].id); return; }
    const target = leads[index + dir];
    if (target) select(target.id);
    else if (dir === 1 && nextCursor) loadMore();
  };
  const goStepRef = useRef(goStep);
  useEffect(() => { goStepRef.current = goStep; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || (e.key !== 'j' && e.key !== 'k')) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      goStepRef.current(e.key === 'j' ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // La abierta, a la vista en la lista (con j/k puede quedar abajo del scroll).
  useEffect(() => {
    if (!openId) return;
    listRef.current?.querySelector<HTMLElement>(`[data-lead="${openId}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [openId]);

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
            {/* De toda la empresa: no cambia con la búsqueda ni los filtros. */}
            {data && <p className={screenLeadClass}>{data.sinResponder === 0 ? 'Todas respondidas' : `${data.sinResponder.toLocaleString('es-AR')} sin responder`}</p>}
          </div>
          {data && data.projects.length > 0 && <button type="button" onClick={openNew} className={btnMain}>Cargar consulta</button>}
        </div>

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && (
          <div className="grid gap-4 xl:grid-cols-[400px_minmax(0,1fr)] items-start">
            <section aria-label="Bandeja de consultas" className={`${hasId ? 'max-xl:hidden ' : ''}min-w-0 xl:sticky xl:top-[calc(var(--app-bar-h)+16px)]`}>
              <Card padded={false} className="overflow-clip flex flex-col xl:max-h-[calc(100dvh-var(--app-bar-h)-32px)]">
                <div className="p-3 flex flex-col gap-2.5 border-b border-gray-100 shrink-0">
                  <SegmentedTabs<StageFilter>
                    label="Etapa"
                    value={stage}
                    onChange={setStage}
                    compact
                    options={[
                      { value: 'all', label: tabLabel('Todas', data.counts.all) },
                      ...LEAD_STAGES.map((s) => ({ value: s as StageFilter, label: tabLabel(consultaStageTab(s), data.counts[s]) })),
                      { value: 'descartadas', label: tabLabel('Descartadas', data.counts.descartadas) },
                    ]}
                  />
                  <div className="flex gap-2">
                    <input
                      type="search" aria-label="Buscar" placeholder="Buscar"
                      value={text} onChange={(e) => setText(e.target.value)} className={`${fieldClass} flex-1 min-w-0`}
                    />
                    {canMine && (
                      <button
                        type="button" aria-pressed={mine} onClick={() => setResponsable(mine ? '' : (meId as string))}
                        title="Las que tenés asignadas"
                        className={`${btnSecondary} shrink-0 !px-3 ${mine ? '!bg-gray-900 !border-gray-900 !text-white' : ''}`}
                      >
                        <UserRound size={16} aria-hidden="true" />
                        Mías
                      </button>
                    )}
                    <button
                      type="button" aria-expanded={filtersOpen} aria-controls="consultas-filtros" onClick={() => setFiltersOpen((o) => !o)}
                      title="Filtros: proyecto y responsable"
                      className={`${btnSecondary} shrink-0 !px-3 ${filtersOpen ? '!border-gray-900' : ''}`}
                    >
                      <SlidersHorizontal size={16} aria-hidden="true" />
                      {/* Solo el ícono: el buscador necesita el ancho (al lado va "Mías"). */}
                      <span className="sr-only">Filtros</span>
                      {activeFilters > 0 && (
                        <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-gray-900 text-white text-[11px] font-semibold tabular-nums">
                          {activeFilters}<span className="sr-only"> {activeFilters === 1 ? 'activo' : 'activos'}</span>
                        </span>
                      )}
                    </button>
                  </div>
                  {/* Accesos rápidos por el próximo paso: solo si hay alguna (o si no se pudo contar). */}
                  {PASOS_VISIBLES(data.pasos, paso).length > 0 && (
                    <div className="flex gap-2 flex-wrap" role="group" aria-label="Próximo paso">
                      {PASOS_VISIBLES(data.pasos, paso).map((p) => {
                        const on = paso === p;
                        const n = data.pasos?.[p];
                        return (
                          <button
                            key={p} type="button" aria-pressed={on} onClick={() => setPaso(on ? '' : p)}
                            className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-8 px-3 rounded-full border text-[13px] font-medium transition-colors ${
                              on ? 'bg-gray-900 border-gray-900 text-white' : 'bg-white border-gray-300 text-gray-800 hover:border-gray-400'
                            }`}
                          >
                            {PASO_LABEL[p]}
                            {n !== undefined && ' '}
                            {n !== undefined && <span className={`tabular-nums ${on ? '' : p === 'vencido' ? 'text-red-700' : 'text-gray-600'}`}>{n.toLocaleString('es-AR')}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {filtersOpen && (
                    <div id="consultas-filtros" className="flex flex-col gap-2.5">
                      <select aria-label="Proyecto" value={project} onChange={(e) => setProject(e.target.value)} className={fieldClass}>
                        <option value="">Todos los proyectos</option>
                        {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <select aria-label="Responsable" value={responsable} onChange={(e) => setResponsable(e.target.value)} className={fieldClass}>
                        <option value="">Todos los responsables</option>
                        <option value="sin">Sin asignar</option>
                        {members.map((m) => <option key={m.userId} value={m.userId}>{m.label}</option>)}
                      </select>
                      {activeFilters > 0 && (
                        <button type="button" onClick={() => { setProject(''); setResponsable(''); }} className={`${linkBtn} self-start !px-0`}>Limpiar filtros</button>
                      )}
                    </div>
                  )}
                </div>
                {!selecting ? (
                  <div className="px-4 py-2 flex items-center justify-between gap-2 border-b border-gray-100 text-xs text-gray-600 shrink-0">
                    <span className="tabular-nums whitespace-nowrap">
                      {nextCursor
                        ? `${leads.length.toLocaleString('es-AR')} de ${total.toLocaleString('es-AR')}`
                        : `${leads.length.toLocaleString('es-AR')} ${leads.length === 1 ? 'consulta' : 'consultas'}`}
                    </span>
                    <span className="flex items-center gap-1">
                      <select
                        aria-label="Orden" value={ordenDe(orden, stage)} onChange={(e) => setOrden(e.target.value as Orden)}
                        className="min-h-[44px] sm:min-h-8 rounded-md border-0 bg-transparent text-xs text-gray-700 cursor-pointer"
                      >
                        <option value="viejas">Viejas primero</option>
                        <option value="recientes">Nuevas primero</option>
                      </select>
                      {leads.length > 0 && <button type="button" onClick={() => setSelecting(true)} className={`${linkBtn} !text-xs`}>Seleccionar</button>}
                    </span>
                  </div>
                ) : (
                  <div role="toolbar" aria-label="Acciones sobre las elegidas" className="px-4 py-2.5 flex flex-col gap-2 border-b border-gray-100 bg-white shrink-0 max-xl:sticky max-xl:top-[var(--app-bar-h)] max-xl:z-10">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <label className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-8 text-gray-700 cursor-pointer">
                        <input
                          type="checkbox" aria-label="Elegir todas" className="size-4 accent-gray-900"
                          checked={chosen.length > 0 && chosen.length === leads.length}
                          ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < leads.length; }}
                          onChange={(e) => setChosen(e.target.checked ? new Set(leads.map((l) => l.id)) : new Set())}
                        />
                        <span className="tabular-nums">{chosen.length === 0 ? 'Elegí consultas' : `${chosen.length} ${chosen.length === 1 ? 'elegida' : 'elegidas'}`}</span>
                      </label>
                      {/* Descartar arriba: abajo quedan los dos selectores, a lo ancho (en el celular no entraban tres). */}
                      <span className="flex items-center gap-1">
                        <button type="button" disabled={chosen.length === 0 || bulkBusy} onClick={bulkDiscard} className={`${btnSecondary} !min-h-9 !px-3 !text-[13px]`}>
                          {stage === 'descartadas' ? 'Recuperar' : 'Descartar'}
                        </button>
                        <button type="button" onClick={stopSelecting} className={`${linkBtn} !text-xs !text-gray-700`}>Cancelar</button>
                      </span>
                    </div>
                    <div className="flex gap-2">
                      {stage !== 'descartadas' && (
                        <select
                          aria-label="Pasar a" value="" disabled={chosen.length === 0 || bulkBusy}
                          onChange={(e) => bulkStage(e.target.value)} className={`${fieldClass} flex-1 min-w-0 !min-h-10 disabled:opacity-50`}
                        >
                          <option value="">{bulkBusy ? 'Guardando…' : 'Pasar a…'}</option>
                          {LEAD_STAGES.map((s) => <option key={s} value={s}>{consultaStageLabel(s)}</option>)}
                        </select>
                      )}
                      <select
                        aria-label="Asignar a" value="" disabled={chosen.length === 0 || bulkBusy}
                        onChange={(e) => bulkAssign(e.target.value)} className={`${fieldClass} flex-1 min-w-0 !min-h-10 disabled:opacity-50`}
                      >
                        <option value="">{bulkBusy ? 'Guardando…' : 'Asignar a…'}</option>
                        <option value="sin">Sin asignar</option>
                        {members.map((m) => <option key={m.userId} value={m.userId}>{m.label}</option>)}
                      </select>
                    </div>
                  </div>
                )}
                <div aria-live="polite" className="empty:hidden shrink-0 border-b border-gray-100 p-2">
                  {nuevas > 0 && (
                    <button type="button" onClick={() => setReloadTick((t) => t + 1)} className="w-full min-h-10 rounded-[10px] bg-amber-50 text-sm font-medium text-amber-900 hover:bg-amber-100">
                      {nuevas === 1 ? 'Llegó 1 consulta nueva' : `Llegaron ${nuevas.toLocaleString('es-AR')} consultas nuevas`} · Ver
                    </button>
                  )}
                </div>
                <div ref={listRef} className={`xl:min-h-0 xl:flex-1 xl:overflow-y-auto overscroll-contain transition-opacity${loading ? ' opacity-60' : ''}`}>
                  {leads.length === 0 ? (
                    <p className="m-0 p-4 text-sm text-gray-600">No hay consultas para estos filtros.</p>
                  ) : (
                    <ul className="m-0 p-0 list-none flex flex-col">
                      {leads.map((l) => {
                        const on = l.id === openId;
                        const age = leadAgeDays(l.createdAt, now);
                        const src = sourceLabel(l.source);
                        const hasStep = !!(l.nextStep || l.nextStepAt);
                        const noStep = !hasStep && WORKING.has(l.status) && !l.discardedAt; // la están trabajando y nadie anotó qué sigue
                        const preview = hasStep || noStep ? null : messagePreview(l.message);
                        const unanswered = l.status === 'nuevo' && !l.discardedAt;
                        const late = unanswered && age >= UNANSWERED_ALERT_DAYS;
                        const who = memberLabel(l.assignedTo);
                        // Saldrá de la lista al actualizar: cambió de etapa, o de responsable con ese filtro puesto.
                        const stale = (stage !== 'all' && stage !== 'descartadas' && l.status !== stage)
                          || (responsable === 'sin' ? l.assignedTo !== null : !!responsable && l.assignedTo !== responsable)
                          || (paso === 'vencido' && !(l.nextStepAt && l.nextStepAt < today))
                          || (paso === 'hoy' && l.nextStepAt !== today);
                        const picked = selIds.has(l.id);
                        const body = (
                          <span className="min-w-0 flex-1 flex flex-col gap-0.5">
                            <span className="flex justify-between gap-2">
                              <span className="text-sm font-semibold text-gray-900 truncate">{leadDisplayName(l)}</span>
                              <span
                                title={`${unanswered ? 'Sin responder' : 'Llegó'} ${age <= 0 ? 'hoy' : age === 1 ? 'ayer' : `hace ${age} días`}`}
                                className={`text-xs tabular-nums shrink-0 ${late ? 'text-red-700 font-medium' : 'text-gray-600'}`}
                              >
                                {ageText(age)}
                              </span>
                            </span>
                            <span className="text-[13px] text-gray-600 truncate">{l.projectName}{l.unitName ? ` · ${l.unitName}` : ''}</span>
                            {hasStep && (
                              <span className="text-[13px] text-gray-700 truncate">
                                {l.nextStep ?? 'Próximo paso'}
                                {l.nextStepAt && <span className={l.nextStepAt < today ? 'text-red-700 font-medium' : 'text-gray-600'}> · {fmtDay(l.nextStepAt)}</span>}
                              </span>
                            )}
                            {noStep && <span className="text-[13px] text-amber-800">Sin próximo paso</span>}
                            {preview && <span className="text-[13px] text-gray-600 truncate">“{preview}”</span>}
                            <span className="flex items-center gap-1.5 mt-1 flex-wrap">
                              {late ? <Badge tone="danger">{SIN_RESPONDER}</Badge> : <Badge tone={stageTone(l.status)}>{consultaStageLabel(l.status)}</Badge>}
                              {src && <Badge>{src}</Badge>}
                              {l.locale === 'en' && <span title={marcaIdioma('en') ?? undefined}><Badge>EN</Badge></span>}
                              {!!l.repetidas && <span title="Esta persona hizo más de una consulta (mismo teléfono o mail)"><Badge tone="warn">{l.repetidas + 1} consultas</Badge></span>}
                              <span className={`inline-flex items-center gap-1 text-xs ${who ? 'text-gray-700' : 'text-gray-500'}`}>
                                <UserRound size={12} aria-hidden="true" />{who ?? 'Sin asignar'}
                              </span>
                            </span>
                          </span>
                        );
                        return (
                          <li key={l.id} data-lead={l.id} className={`border-t border-gray-100 first:border-t-0${stale ? ' opacity-60' : ''}`}>
                            {selecting ? (
                              <label className={`flex gap-3 px-4 py-3.5 min-h-[44px] cursor-pointer hover:bg-gray-50 ${picked ? 'bg-gray-100' : ''}`}>
                                <span className="w-8 shrink-0 flex justify-center pt-0.5">
                                  <input type="checkbox" checked={picked} onChange={() => toggle(l.id)} aria-label={`Elegir ${leadDisplayName(l)}`} className="size-4 accent-gray-900" />
                                </span>
                                {body}
                              </label>
                            ) : (
                              <a
                                href={hrefFor(l.id)}
                                onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); select(l.id); } }}
                                aria-current={on ? 'true' : undefined}
                                className={`flex gap-3 px-4 py-3.5 min-h-[44px] hover:bg-gray-50 ${on ? 'bg-gray-100 shadow-[inset_3px_0_0_var(--color-brand-700)]' : ''}`}
                              >
                                <Avatar name={l.name} email={l.email} tone={l.status === 'nuevo' ? 'amber' : 'gray'} />
                                {body}
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {nextCursor && (
                    <div ref={sentinelRef} className="px-4 py-3 border-t border-gray-100 flex items-center justify-center gap-2 text-sm">
                      {more === 'error' && <span role="alert" className="text-red-700">No se pudieron cargar más.</span>}
                      <button type="button" disabled={more === 'loading'} onClick={loadMore} className={linkBtn}>
                        {more === 'loading' ? 'Cargando…' : more === 'error' ? 'Reintentar' : `Cargar más (${Math.max(0, total - leads.length).toLocaleString('es-AR')} restantes)`}
                      </button>
                    </div>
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
                  onBack={() => select(null)} onStage={(s) => changeStatus(current, s)} onOpen={(path) => open(current, path)}
                  onUpdated={(patch) => updateLead(current.id, patch)}
                  onDiscardChange={(nowDiscarded) => discardChanged(current, nowDiscarded)}
                  onDirtyChange={onDirtyChange}
                  onSelectOther={(id) => select(id)}
                  nav={index >= 0 ? {
                    position: index + 1, count: nextCursor ? total : leads.length,
                    hasPrev: index > 0, hasNext: index < leads.length - 1 || !!nextCursor,
                    onPrev: () => goStep(-1), onNext: () => goStep(1),
                  } : null}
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

interface DetailNav { position: number; count: number; hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: () => void }
const navBtn = 'inline-flex items-center justify-center size-11 sm:size-9 rounded-lg border border-gray-300 bg-white text-gray-800 hover:border-gray-400 disabled:opacity-40 disabled:pointer-events-none';

// "3 de 50" y las flechas. En el celular van arriba, junto a "Volver"; en escritorio, en la cabecera.
function NavArrows({ nav, className = '' }: { nav: DetailNav; className?: string }) {
  return (
    <div className={`shrink-0 flex items-center gap-1.5 text-xs text-gray-600 ${className}`}>
      <span className="tabular-nums">{nav.position.toLocaleString('es-AR')} de {nav.count.toLocaleString('es-AR')}</span>
      <button type="button" aria-label="Consulta anterior" title="Anterior (k)" disabled={!nav.hasPrev} onClick={nav.onPrev} className={navBtn}><ChevronUp size={16} aria-hidden="true" /></button>
      <button type="button" aria-label="Consulta siguiente" title="Siguiente (j)" disabled={!nav.hasNext} onClick={nav.onNext} className={navBtn}><ChevronDown size={16} aria-hidden="true" /></button>
    </div>
  );
}

// Las otras consultas de la misma persona en la empresa (mismo teléfono o mail). Si falla, no se muestran.
function useOtrasConsultas(leadId: string): CompanyLead[] {
  const [res, setRes] = useState<{ id: string; leads: CompanyLead[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/empresa/consultas?relacionadas=${encodeURIComponent(leadId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { leads?: CompanyLead[] } | null) => { if (!cancelled) setRes({ id: leadId, leads: d?.leads ?? [] }); })
      .catch(() => { if (!cancelled) setRes({ id: leadId, leads: [] }); });
    return () => { cancelled = true; };
  }, [leadId]);
  return res?.id === leadId ? res.leads : [];
}

function OtrasConsultas({ leadId, now, onSelect }: { leadId: string; now: Date; onSelect: (id: string) => void }) {
  const otras = useOtrasConsultas(leadId);
  if (otras.length === 0) return null;
  return (
    <section aria-label="Otras consultas de esta persona" className="px-5 py-4 border-b border-gray-100 flex flex-col gap-2">
      <div>
        <h3 className="m-0 text-[13px] font-medium text-gray-700">Otras consultas de esta persona</h3>
        <p className="m-0 mt-0.5 text-xs text-gray-600">Mismo teléfono o mail. Fijate quién la atiende antes de escribirle.</p>
      </div>
      <ul className="m-0 p-0 list-none rounded-[10px] border border-gray-200 divide-y divide-gray-100 overflow-hidden">
        {otras.map((o) => {
          const age = leadAgeDays(o.createdAt, now);
          return (
            <li key={o.id}>
              <button type="button" onClick={() => onSelect(o.id)} className="w-full text-left flex items-center gap-3 px-3.5 py-2.5 min-h-[44px] hover:bg-gray-50">
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="text-sm text-gray-900 truncate">{o.projectName}{o.unitName ? ` · ${o.unitName}` : ''}</span>
                  <span className="text-xs text-gray-600 truncate">
                    {[o.discardedAt ? 'Descartada' : consultaStageLabel(o.status), age <= 0 ? 'hoy' : age === 1 ? 'ayer' : `hace ${age} días`].join(' · ')}
                  </span>
                </span>
                <ChevronRight size={16} aria-hidden="true" className="text-gray-400 shrink-0" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Detail({ lead, now, discarded, members, projects, saving, opening, anyOpening, onBack, onStage, onOpen, onUpdated, onDiscardChange, onDirtyChange, onSelectOther, nav = null }: {
  lead: CompanyLead; now: Date; discarded: boolean; members: Assignee[]; projects: { id: string; name: string }[]; saving: boolean; opening: boolean; anyOpening: boolean;
  onBack: () => void; onStage: (s: string) => Promise<boolean>; onOpen: (path?: string) => void;
  onUpdated: (patch: Partial<FollowUpLead>) => void; onDiscardChange: (discarded: boolean) => void; onDirtyChange: (dirty: boolean) => void;
  /** Abre otra consulta de la bandeja (una de la misma persona). */
  onSelectOther: (id: string) => void;
  /** Lugar en la lista y anterior/siguiente; null si la consulta no está en la lista (vino por link). */
  nav?: DetailNav | null;
}) {
  const [scheduling, setScheduling] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Después de escribirle o llamarle a una nueva: ofrecer pasarla a Contactado (no se hace solo: puede que no haya mandado nada).
  const [askContacted, setAskContacted] = useState(false);
  const [marking, setMarking] = useState(false);
  const reached = () => { if (lead.status === 'nuevo' && !discarded) setAskContacted(true); };
  const markContacted = async () => {
    setMarking(true);
    const ok = await onStage('contactado');
    setMarking(false);
    if (ok) { setAskContacted(false); setActivityTick((n) => n + 1); }
  };
  const [activityTick, setActivityTick] = useState(0);
  const onSchedule = () => setScheduling(true);
  const wa = waLink(lead.phone);
  const age = leadAgeDays(lead.createdAt, now);
  const where = lead.unitName
    ? `la unidad ${lead.unitName}${lead.projectName ? ` de ${lead.projectName}` : ''}`
    : lead.projectName || 'el proyecto';
  const subtitle = [`Consultó por ${where}`, sourceOrigin(lead.source)].filter(Boolean).join(' ') + ` · ${fmtDate(lead.createdAt)}`;
  const calificacion = lead.calificacion ? filasCalificacion(lead.calificacion) : [];
  // En el chat y en WhatsApp el texto lo arma el bot con la conversación; en un formulario, lo escribió la persona.
  const messageTitle = lead.source === 'chat_web' || lead.source === 'whatsapp_bot' ? 'Resumen del chat' : 'Mensaje';
  // Botón principal: WhatsApp; sin WhatsApp, mail; sin mail, llamar. Los demás canales van al menú.
  const mailto = lead.email ? `mailto:${lead.email}` : null;
  const tel = lead.phone ? `tel:${lead.phone}` : null;
  const main = wa ? { label: 'WhatsApp', href: withWhatsappText(wa, whatsappGreeting(lead)), blank: true } : mailto ? { label: 'Escribir mail', href: mailto, blank: false } : tel ? { label: 'Llamar', href: tel, blank: false } : null;
  const rest: { label: string; run: () => void; disabled?: boolean }[] = [
    ...(tel && main?.href !== tel ? [{ label: 'Llamar', run: () => { window.location.href = tel; reached(); } }] : []),
    ...(mailto && main?.href !== mailto ? [{ label: 'Escribir mail', run: () => { window.location.href = mailto; reached(); } }] : []),
    { label: opening ? 'Abriendo…' : 'Abrir en el proyecto', run: () => onOpen(), disabled: anyOpening },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="xl:hidden flex items-center justify-between gap-2">
        <button type="button" onClick={onBack} className={`${linkBtn} !px-0 whitespace-nowrap`}>← <span className="max-[400px]:hidden">&nbsp;Volver a</span>&nbsp;Consultas</button>
        {nav && <NavArrows nav={nav} />}
      </div>
      <Card padded={false} className="overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col gap-4">
          <div className="flex items-start gap-3.5">
            <Avatar name={lead.name} email={lead.email} tone={lead.status === 'nuevo' ? 'amber' : 'gray'} size={40} />
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="m-0 text-lg font-semibold text-gray-900 break-words">{leadDisplayName(lead)}</h2>
                {lead.locale === 'en' && <span title={marcaIdioma('en') ?? undefined}><Badge>EN</Badge></span>}
                {/* La etapa se ve en los botones de abajo; acá solo lo que pide atención. */}
                {discarded && <Badge>Descartada</Badge>}
                {lead.status === 'nuevo' && !discarded && age >= UNANSWERED_ALERT_DAYS && <Badge tone="danger" dot>{age} días sin responder</Badge>}
              </div>
              <span className="text-[13px] text-gray-600">{subtitle}</span>
            </div>
            {nav && <NavArrows nav={nav} className="max-xl:hidden" />}
          </div>
          {/* Lo principal a la vista (escribirle y agendar), el resto en "Más". */}
          <div className="flex gap-2 flex-wrap max-sm:flex-nowrap [&>*]:max-sm:flex-1 [&>*]:max-sm:!px-2.5 [&>*]:whitespace-nowrap">
            {main && <a href={main.href} target={main.blank ? '_blank' : undefined} rel={main.blank ? 'noopener noreferrer' : undefined} onClick={reached} className={btnMain}>{main.label}</a>}
            {!discarded && <button type="button" onClick={onSchedule} className={btn}><span>Agendar<span className="max-[400px]:hidden"> visita</span></span></button>}
            <div className="relative z-20 max-sm:!flex-none">
              <button type="button" aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)} className={`${btn} !px-3.5 max-sm:!w-11 max-sm:!px-0`}>
                <span className="max-sm:sr-only">Más</span>
                <ChevronDown size={16} aria-hidden="true" className="max-sm:hidden" />
                <MoreHorizontal size={18} aria-hidden="true" className="sm:hidden" />
              </button>
              <Popover open={moreOpen} onClose={() => setMoreOpen(false)} role="menu" ariaLabel="Más acciones" className="w-52 py-1">
                {rest.map((a) => (
                  <MenuItem key={a.label} disabled={a.disabled} onClick={() => { setMoreOpen(false); a.run(); }}>{a.label}</MenuItem>
                ))}
              </Popover>
            </div>
          </div>
          {askContacted && lead.status === 'nuevo' && (
            <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
              <span className="flex-1 min-w-[180px]">¿Ya le escribiste? Pasala a Contactado así sale de &quot;sin responder&quot;.</span>
              <span className="flex items-center gap-1 max-sm:w-full max-sm:flex-wrap max-sm:justify-center">
                <button type="button" disabled={marking} onClick={markContacted} className={`${btnPrimary} !min-h-10 !px-3.5 whitespace-nowrap max-sm:w-full`}>{marking ? 'Guardando…' : 'Marcar como contactado'}</button>
                <button type="button" onClick={() => setAskContacted(false)} className={`${linkBtn} !text-amber-900 whitespace-nowrap`}>Ahora no</button>
              </span>
            </div>
          )}
        </div>

        {(lead.message || lead.channel || calificacion.length > 0) && (
          <section aria-label="Consulta" className="px-5 py-4 border-b border-gray-100 flex flex-col gap-2">
            {lead.message && (
              <>
                <h3 className="m-0 text-[13px] font-medium text-gray-700">{messageTitle}</h3>
                <p className="m-0 rounded-[10px] bg-[#F5F3EE] px-3.5 py-3 text-sm text-gray-900 whitespace-pre-wrap break-words">{lead.message}</p>
              </>
            )}
            {(lead.channel || calificacion.length > 0) && (
              <div>
                {lead.channel && <Row label="Canal">{lead.channel}</Row>}
                {calificacion.map(([k, v]) => <Row key={k} label={k}>{v}</Row>)}
              </div>
            )}
          </section>
        )}

        {lead.conversationId && (
          <div className="px-5 py-4 border-b border-gray-100">
            <LeadConversation
              key={lead.conversationId} conversationId={lead.conversationId} startOpen={lead.status === 'nuevo' && !discarded}
              onReply={() => onOpen(`/admin/leads?tab=conversaciones&c=${encodeURIComponent(lead.conversationId as string)}`)}
            />
          </div>
        )}

        {/* Solo se piden si el servidor ya la marcó como repetida. */}
        {!!lead.repetidas && <OtrasConsultas leadId={lead.id} now={now} onSelect={onSelectOther} />}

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

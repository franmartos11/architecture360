'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui/ToastProvider';
import { Badge, Card, CardHeader, IconButton, PageHeader, SegmentedTabs, btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import ResponsiveTable from '@/components/admin/ResponsiveTable';
import Sheet from '@/components/admin/Sheet';
import ScheduleVisitSheet, { type ScheduleLead } from '@/components/admin/ScheduleVisitSheet';
import { openProject } from '@/lib/open-project';
import {
  GRID_END_HOUR, GRID_ROW_PX, GRID_START_HOUR, dayKey, dayLayout, groupVisitsByDay, mondayOf, shiftKey, visitasQuery, weekDays, weekOf,
} from '@/lib/visit-days';
import type { CompanyVisit, VisitasData } from '@/lib/company/visitas-data';
import { useNow, useStaleReload } from '@/lib/use-stale-reload';

// Agenda de visitas de todos los proyectos de la empresa (administradores y gestores):
// semana (grilla de 9 a 19 h; un día por vez en el celular) o lista. La vista y la semana
// viven en la URL (?vista=lista|semana&semana=YYYY-MM-DD). Agendar una visita abre una hoja (ScheduleVisitSheet).
// El servidor entrega la agenda y las consultas sin visita ya cargadas (page.tsx);
// acá solo se vuelve a pedir al cambiar de semana, vista o proyecto, después de
// agendar, o al volver con atrás/adelante a una página vieja (renderedAt). Un
// initialData nuevo no pisa nada.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md

type When = 'proximas' | 'pasadas';
type Vista = 'semana' | 'lista';

const STATUSES: { id: string; label: string }[] = [
  { id: 'agendada', label: 'Agendada' },
  { id: 'confirmada', label: 'Confirmada' },
  { id: 'cancelada', label: 'Cancelada' },
  { id: 'realizada', label: 'Realizada' },
  { id: 'no_vino', label: 'No vino' },
];
const FORBIDDEN = 'Esto es para administradores y gestores de la empresa.';
const TZ = 'America/Argentina/Buenos_Aires';
const HOURS = Array.from({ length: GRID_END_HOUR - GRID_START_HOUR }, (_, i) => GRID_START_HOUR + i);
const GRID_H = HOURS.length * GRID_ROW_PX;
const linkBtn = 'inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-semibold text-brand-700 hover:underline disabled:opacity-60';

const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ });
const statusLabel = (s: string) => STATUSES.find((x) => x.id === s)?.label ?? s;
const statusTone = (s: string) => (s === 'confirmada' ? 'ok' : s === 'agendada' ? 'new' : s === 'cancelada' ? 'danger' : s === 'no_vino' ? 'warn' : 'neutral') as 'ok' | 'new' | 'danger' | 'warn' | 'neutral';
const blockTone = (s: string) =>
  s === 'confirmada' ? 'bg-brand-50 border-brand-700 text-brand-700'
    : s === 'agendada' ? 'bg-amber-50 border-amber-600 text-amber-800'
      : s === 'cancelada' ? 'bg-red-50 border-red-700 text-red-700 line-through'
        : s === 'no_vino' ? 'bg-amber-100 border-amber-600 text-amber-800'
          : 'bg-gray-100 border-gray-400 text-gray-700';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function weekTitle(monday: string): string {
  const sunday = shiftKey(monday, 6);
  const [y1, m1, d1] = monday.split('-').map(Number);
  const [y2, m2, d2] = sunday.split('-').map(Number);
  if (m1 === m2) return `${d1} – ${d2} de ${MONTHS[m2 - 1]} ${y2}`;
  const short = (m: number) => MONTHS[m - 1].slice(0, 3);
  return y1 === y2 ? `${d1} ${short(m1)} – ${d2} ${short(m2)} ${y2}` : `${d1} ${short(m1)} ${y1} – ${d2} ${short(m2)} ${y2}`;
}

const companion = (v: CompanyVisit) => (v.assignedTo ? `Acompaña: ${v.assignedName ?? 'Sin nombre'}` : null);

export default function VisitasView({ initialData, initialError = null, initialNoVisit = null, initialQuery = '', renderedAt }: {
  initialData: VisitasData | null;
  initialError?: string | null;
  /** "Consultas sin visita" ya cargadas; null si no se pudieron cargar en el servidor (se piden acá). */
  initialNoVisit?: ScheduleLead[] | null;
  /** Lo que el servidor le pidió a loadVisitas (como visitasQuery), para no volver a pedirlo. */
  initialQuery?: string;
  /** Cuándo armó el servidor la página (Date.now()): "hoy" se calcula con esa hora. */
  renderedAt?: number;
}) {
  const toast = useToast();
  const pathname = usePathname();
  const search = useSearchParams();
  const now = useNow(renderedAt);
  const today = dayKey(now, TZ);

  const vista: Vista = search.get('vista') === 'lista' ? 'lista' : 'semana';
  const monday = weekOf(search.get('semana'), today);

  const [when, setWhen] = useState<When>('proximas');
  const [project, setProject] = useState('');
  const [pickedDay, setPickedDay] = useState('');
  const [data, setData] = useState<VisitasData | null>(initialData);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>(initialData?.projects ?? []);
  const [loadError, setLoadError] = useState(initialError ?? '');
  const [forbidden, setForbidden] = useState(false);
  // Qué agenda está pintada: la que vino del servidor, y después el último pedido.
  const [loadedKey, setLoadedKey] = useState(`${initialQuery}#0`);
  const loadedRef = useRef(loadedKey);
  const [saving, setSaving] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [scheduleLead, setScheduleLead] = useState<ScheduleLead | null>(null);
  const [noVisit, setNoVisit] = useState<ScheduleLead[]>(initialNoVisit ?? []);
  const [noVisitTick, setNoVisitTick] = useState(0);
  const noVisitLoaded = useRef(initialNoVisit !== null);
  useStaleReload(renderedAt, () => { setReload((n) => n + 1); setNoVisitTick((n) => n + 1); });

  const params = visitasQuery({ vista, monday, when, project });
  const key = `${params}#${reload}`;
  const loading = loadedKey !== key;

  useEffect(() => {
    if (key === loadedRef.current) return; // ya está pintada (la del servidor, o se volvió a una ya cargada)
    let cancelled = false;
    fetch(`/api/admin/empresa/visitas?${params}`)
      .then(async (res) => {
        if (res.status === 401) { window.location.href = '/admin/login'; return; }
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.status === 403) { setForbidden(true); setLoadError(FORBIDDEN); setData(null); return; }
        if (!res.ok) { setLoadError(body.error ?? 'No se pudieron cargar las visitas.'); return; }
        setData(body);
        setProjects(body.projects);
        setLoadError('');
      })
      .catch(() => { if (!cancelled) setLoadError('No se pudieron cargar las visitas. Probá de nuevo en un rato.'); })
      .finally(() => { if (!cancelled) { loadedRef.current = key; setLoadedKey(key); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Consultas sin visita próxima (para invitar): vienen del servidor; se piden de nuevo después de agendar.
  useEffect(() => {
    if (noVisitTick === 0 && noVisitLoaded.current) return;
    let cancelled = false;
    fetch('/api/admin/empresa/visitas/sin-visita')
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => { if (!cancelled && body && Array.isArray(body.leads)) setNoVisit(body.leads); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [noVisitTick]);

  const openSchedule = (lead: ScheduleLead | null) => { setScheduleLead(lead); setScheduling(true); };

  // Solo cambian ?vista= y ?semana=: con el history nativo (Next lo sincroniza con
  // useSearchParams) no se vuelve a armar la página en el servidor; la agenda nueva
  // la pide el efecto de arriba, una sola vez.
  const go = (next: { vista?: Vista; semana?: string }) => {
    const p = new URLSearchParams(search.toString());
    const v = next.vista ?? vista;
    if (v === 'lista') p.set('vista', 'lista'); else p.delete('vista');
    const s = next.semana ?? monday;
    if (s !== mondayOf(today)) p.set('semana', s); else p.delete('semana');
    const qs = p.toString();
    window.history.pushState(null, '', qs ? `${pathname}?${qs}` : pathname);
  };

  const changeStatus = async (visit: CompanyVisit, estado: string) => {
    if (estado === visit.status) return;
    setSaving(visit.id);
    try {
      const res = await fetch(`/api/admin/whatsapp-bot/visitas/${visit.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const msg = body && typeof body.error === 'string' && body.error.trim() ? body.error : 'No se pudo cambiar el estado.';
        toast(msg, 'error');
        return;
      }
      setData((d) => d && { ...d, visits: d.visits.map((v) => (v.id === visit.id ? { ...v, status: estado } : v)) });
    } catch {
      toast('No se pudo cambiar el estado.', 'error');
    } finally {
      setSaving(null);
    }
  };

  const open = async (visit: CompanyVisit) => {
    setOpening(visit.id);
    try {
      await openProject(visit.projectId, '/admin/leads?tab=visitas');
    } catch {
      setOpening(null);
      toast('No se pudo entrar a ese proyecto.', 'error');
    }
  };

  const visits = data?.visits ?? [];
  const selected = visits.find((v) => v.id === selectedId) ?? null;

  const statusSelect = (v: CompanyVisit) => (
    <select
      aria-label={`Estado de la visita de ${v.name || 'sin nombre'}`}
      value={v.status} disabled={saving === v.id}
      onChange={(e) => changeStatus(v, e.target.value)}
      className={`${fieldClass} !w-auto disabled:opacity-60`}
    >
      {!STATUSES.some((s) => s.id === v.status) && <option value={v.status}>{v.status}</option>}
      {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
    </select>
  );
  const openBtn = (v: CompanyVisit) => (
    <button type="button" disabled={opening !== null} onClick={() => open(v)} className={linkBtn}>
      {opening === v.id ? 'Abriendo…' : 'Abrir proyecto'}
    </button>
  );

  return (
    <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]">
      <main className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-7 flex flex-col gap-5">
        <PageHeader
          size="screen"
          hideTitle
          title="Visitas"
          description="Recorridos con personas interesadas"
          actions={!forbidden && (
            <>
              <SegmentedTabs<Vista> label="Vista" value={vista} onChange={(v) => go({ vista: v })} options={[{ value: 'semana', label: 'Semana' }, { value: 'lista', label: 'Lista' }]} />
              {vista === 'lista' && (
                <SegmentedTabs<When> label="Cuándo" value={when} onChange={setWhen} options={[{ value: 'proximas', label: 'Próximas' }, { value: 'pasadas', label: 'Pasadas' }]} />
              )}
              <select aria-label="Proyecto" value={project} onChange={(e) => setProject(e.target.value)} className={`${fieldClass} !w-auto`}>
                <option value="">Todos los proyectos</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" onClick={() => openSchedule(null)} className={btnPrimary}>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
                Agendar visita
              </button>
            </>
          )}
        />

        {loadError && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>
            {!forbidden && <button type="button" onClick={() => setReload((n) => n + 1)} className={btnSecondary}>Reintentar</button>}
          </div>
        )}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && (
        <div className="flex flex-wrap gap-5 items-start">
        <div className="flex-[3_1_620px] min-w-0 flex flex-col gap-5">
        {vista === 'semana' && (
          <div className={`min-w-0 ${loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}`}>
            <WeekView
              monday={monday} today={today} visits={visits} pickedDay={pickedDay}
              onPickDay={setPickedDay} onSelect={setSelectedId}
              onShift={(n) => go({ semana: shiftKey(monday, 7 * n) })}
              onToday={() => { setPickedDay(''); go({ semana: mondayOf(today) }); }}
            />
          </div>
        )}

        {vista === 'lista' && (
          <div className={`flex flex-col gap-6 ${loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}`}>
            {visits.length === 0 && (
              <Card className="text-sm text-gray-600">{when === 'proximas' ? 'No hay visitas próximas.' : 'No hubo visitas en los últimos 60 días.'}</Card>
            )}
            {groupVisitsByDay(visits, now).map((g) => (
              <section key={g.key} className="flex flex-col gap-3">
                <h2 className="m-0 text-base font-semibold text-gray-900">{g.label}</h2>
                <Card padded={false} className="overflow-hidden max-sm:border-0 max-sm:bg-transparent">
                  <ResponsiveTable
                    rows={g.visits}
                    rowKey={(v) => v.id}
                    columns={[
                      { key: 'hora', header: 'Hora', className: 'tabular-nums font-semibold', cell: (v) => fmtTime(v.start) },
                      {
                        key: 'persona', header: 'Persona',
                        cell: (v) => (
                          <div className="min-w-0">
                            <div className="font-medium text-gray-900">{v.name || 'Sin nombre'}</div>
                            {v.phone && <a href={`tel:${v.phone}`} className="text-sm text-brand-700 hover:underline">{v.phone}</a>}
                            {companion(v) && <p className="m-0 text-sm text-gray-700">{companion(v)}</p>}
                            {v.notes && <p className="m-0 text-sm text-gray-600 break-words">{v.notes}</p>}
                          </div>
                        ),
                      },
                      { key: 'proyecto', header: 'Proyecto', cell: (v) => v.projectName },
                      { key: 'estado', header: 'Estado', cell: statusSelect },
                      { key: 'accion', header: '', className: 'text-right', cell: openBtn },
                    ]}
                    card={(v) => (
                      <div className="rounded-2xl border border-gray-200 bg-white p-4 flex flex-col gap-3">
                        <div className="flex items-baseline gap-3">
                          <span className="font-semibold text-gray-900 tabular-nums">{fmtTime(v.start)}</span>
                          <span className="font-medium text-gray-900 min-w-0 break-words">{v.name || 'Sin nombre'}</span>
                        </div>
                        <div className="text-sm text-gray-600 flex flex-wrap gap-x-3">
                          {v.phone && <a href={`tel:${v.phone}`} className="inline-flex items-center min-h-[44px] text-brand-700 hover:underline">{v.phone}</a>}
                          <span className="inline-flex items-center">{v.projectName}</span>
                        </div>
                        {companion(v) && <p className="m-0 text-sm text-gray-700">{companion(v)}</p>}
                        {v.notes && <p className="m-0 text-sm text-gray-600 break-words">{v.notes}</p>}
                        <div className="flex gap-2 items-center">{statusSelect(v)}{openBtn(v)}</div>
                      </div>
                    )}
                  />
                </Card>
              </section>
            ))}
          </div>
        )}
        </div>
        <aside className="flex-[1_1_300px] min-w-0">
          <Card padded={false} className="overflow-hidden">
            <div className="px-5 pt-4 flex flex-col gap-0.5">
              <CardHeader title="Consultas sin visita" />
              <p className="m-0 text-[13px] text-gray-600">Buenas candidatas para invitar.</p>
            </div>
            {noVisit.length === 0 ? (
              <p className="m-0 px-5 py-4 text-sm text-gray-600">Todas las consultas tienen una visita agendada.</p>
            ) : (
              <ul className="m-0 p-0 list-none mt-3">
                {noVisit.slice(0, 6).map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-5 py-2.5 border-t border-gray-100">
                    <div className="flex-1 min-w-0 flex flex-col">
                      <span className="text-sm font-medium text-gray-900 truncate">{l.name || 'Sin nombre'}</span>
                      <span className="text-xs text-gray-600 truncate">{l.unitName || l.projectName || 'General'}</span>
                    </div>
                    <button type="button" onClick={() => openSchedule(l)} className={linkBtn}>Elegir</button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
        </div>
        )}
      </main>

      {data && (
        <ScheduleVisitSheet
          open={scheduling} projects={projects} lead={scheduleLead} defaultProjectId={project}
          onClose={() => setScheduling(false)}
          onScheduled={() => { setScheduling(false); setReload((n) => n + 1); setNoVisitTick((n) => n + 1); }}
        />
      )}

      <Sheet
        open={!!selected}
        onClose={() => setSelectedId(null)}
        title={selected ? `${fmtTime(selected.start)} · ${selected.name || 'Sin nombre'}` : ''}
        footer={selected && openBtn(selected)}
      >
        {selected && (
          <div className="flex flex-col gap-4 text-sm text-gray-900">
            <div className="flex items-center gap-2"><Badge tone={statusTone(selected.status)} dot>{statusLabel(selected.status)}</Badge><span className="text-gray-600">{fmtTime(selected.start)} a {fmtTime(selected.end)}</span></div>
            <p className="m-0 text-gray-600">{selected.projectName}</p>
            {companion(selected) && <p className="m-0 text-gray-900">{companion(selected)}</p>}
            {selected.phone && <a href={`tel:${selected.phone}`} className="inline-flex items-center min-h-[44px] text-brand-700 font-medium hover:underline">{selected.phone}</a>}
            {selected.notes && <p className="m-0 text-gray-600 break-words">{selected.notes}</p>}
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-gray-500">Estado</span>
              {statusSelect(selected)}
            </label>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function WeekView({ monday, today, visits, pickedDay, onPickDay, onSelect, onShift, onToday }: {
  monday: string;
  today: string;
  visits: CompanyVisit[];
  pickedDay: string;
  onPickDay: (d: string) => void;
  onSelect: (id: string) => void;
  onShift: (n: number) => void;
  onToday: () => void;
}) {
  const days = weekDays(monday, TZ);
  const byDay = new Map<string, CompanyVisit[]>();
  for (const v of visits) {
    const k = dayKey(new Date(v.start), TZ);
    byDay.set(k, [...(byDay.get(k) ?? []), v]);
  }
  const active = visits.filter((v) => v.status !== 'cancelada').length;
  const activeDay = days.some((d) => d.date === pickedDay) ? pickedDay : days.some((d) => d.date === today) ? today : days[0].date;
  const chevron = (d: string) => <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

  return (
    <Card padded={false} className="overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2 flex-wrap">
        <IconButton label="Semana anterior" onClick={() => onShift(-1)}>{chevron('M15 18l-6-6 6-6')}</IconButton>
        <button type="button" onClick={onToday} className={`${btnSecondary} !min-h-[44px] sm:!min-h-9 !px-3`}>Hoy</button>
        <IconButton label="Semana siguiente" onClick={() => onShift(1)}>{chevron('M9 6l6 6-6 6')}</IconButton>
        <span className="ml-1.5 text-[15px] font-semibold text-gray-900">{weekTitle(monday)}</span>
        <span className="flex-1" />
        <Badge tone={active ? 'ok' : 'neutral'}>{active === 0 ? 'Sin visitas esta semana' : active === 1 ? '1 visita esta semana' : `${active} visitas esta semana`}</Badge>
      </div>

      {/* Celular: tira de días y un solo día por vez. */}
      <div className="sm:hidden">
        <div role="tablist" aria-label="Día" className="flex gap-1.5 overflow-x-auto px-4 py-2.5 border-b border-gray-100">
          {days.map((d) => {
            const n = (byDay.get(d.date) ?? []).length;
            const on = d.date === activeDay;
            return (
              <button
                key={d.date} type="button" role="tab" aria-selected={on} onClick={() => onPickDay(d.date)}
                className={`shrink-0 min-h-[44px] min-w-[64px] px-3 rounded-[10px] text-sm font-medium flex flex-col items-center justify-center leading-tight ${on ? 'bg-brand-700 text-white' : 'border border-gray-200 bg-white text-gray-700'}`}
              >
                <span>{d.label}</span>
                <span className={`text-[11px] ${on ? 'text-white' : 'text-gray-500'}`}>{n === 0 ? '·' : n === 1 ? '1 visita' : `${n} visitas`}</span>
              </button>
            );
          })}
        </div>
        <Grid days={days.filter((d) => d.date === activeDay)} today={today} byDay={byDay} onSelect={onSelect} showHeader={false} />
      </div>
      <div className="hidden sm:block overflow-x-auto">
        <div className="min-w-[720px]"><Grid days={days} today={today} byDay={byDay} onSelect={onSelect} showHeader /></div>
      </div>
    </Card>
  );
}

function Grid({ days, today, byDay, onSelect, showHeader }: {
  days: { date: string; label: string }[];
  today: string;
  byDay: Map<string, CompanyVisit[]>;
  onSelect: (id: string) => void;
  showHeader: boolean;
}) {
  return (
    <div className="grid min-w-0" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
      {showHeader && (
        <>
          <div className="border-b border-gray-200 bg-gray-50" />
          {days.map((d) => {
            const [wd, num] = d.label.split(' ');
            return (
              <div key={d.date} className="border-b border-gray-200 border-l border-l-gray-100 bg-gray-50 px-2.5 py-2 flex items-center gap-1.5 text-xs text-gray-500">
                {wd}
                <span className={`text-[13px] font-semibold tabular-nums ${d.date === today ? 'bg-brand-700 text-white rounded-full px-[7px]' : 'text-gray-900'}`}>{num}</span>
              </div>
            );
          })}
        </>
      )}
      <div>
        {HOURS.map((h) => (
          <div key={h} style={{ height: GRID_ROW_PX }} className="border-b border-gray-100 text-[11px] text-gray-500 pt-1 pr-2 text-right box-border tabular-nums">{h}:00</div>
        ))}
      </div>
      {days.map((d) => {
        const blocks = dayLayout(byDay.get(d.date) ?? [], TZ);
        return (
          <div key={d.date} className={`relative border-l border-gray-100 ${d.date === today ? 'bg-gray-50' : ''}`} style={{ height: GRID_H }}>
            {HOURS.map((h) => <div key={h} style={{ height: GRID_ROW_PX }} className="border-b border-gray-100 box-border" />)}
            {blocks.map((b) => (
              <button
                key={b.visit.id} type="button" onClick={() => onSelect(b.visit.id)}
                title={b.outside ? 'Fuera de horario' : undefined}
                style={{ top: b.top + 1, height: b.height - 2, left: `calc(${(b.col / b.cols) * 100}% + 2px)`, width: `calc(${100 / b.cols}% - 4px)` }}
                className={`absolute overflow-hidden rounded-md border-l-[3px] px-1.5 py-0.5 text-left text-xs leading-tight ${blockTone(b.visit.status)} ${b.outside ? 'border-dashed' : ''}`}
              >
                <span className="block font-semibold tabular-nums truncate">{fmtTime(b.visit.start)}{b.outside ? ' · fuera de horario' : ''}</span>
                <span className="block truncate">{b.visit.name || 'Sin nombre'}</span>
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

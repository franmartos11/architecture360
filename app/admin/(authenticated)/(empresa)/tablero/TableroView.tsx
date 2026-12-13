'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import ResponsiveTable from '@/components/admin/ResponsiveTable';
import ScheduleVisitSheet from '@/components/admin/ScheduleVisitSheet';
import PrimerosPasos from '@/components/admin/PrimerosPasos';
import { Avatar, Badge, Card, CardHeader, IconButton, PageHeader, ProgressBar, SegmentedTabs, btnPrimary } from '@/components/admin/panel-ui';
import { openProject as openProjectAndGo } from '@/lib/open-project';
import { sourceLabel } from '@/lib/lead-sources';
import type { TableroData, TableroPeriodo, TableroRange, TableroVisit } from '@/lib/company/tablero-data';
import { useStaleReload } from '@/lib/use-stale-reload';
import { UNANSWERED_ALERT_DAYS, cambioPct, waLink } from '@/lib/company-dashboard';
import { fmtDuracion } from '@/lib/response-times';

// Tablero de la empresa (administradores y gestores): lo urgente primero, la
// semana, de dónde llegan las consultas, el embudo de la consulta a la venta, el
// tiempo de respuesta y cada proyecto. El período (arriba) vale para todo lo que
// cuenta "en el período"; lo de hoy y lo pendiente es siempre al día de hoy.

type Range = TableroRange;
type Visit = TableroVisit;

const RANGES: { value: Range; label: string }[] = [
  { value: '7', label: '7 días' },
  { value: '30', label: '30 días' },
  { value: 'all', label: 'Todo' },
];

const RANGE_TEXT: Record<Range, string> = { '7': 'Últimos 7 días', '30': 'Últimos 30 días', all: 'Todo el historial' };
const AR_TZ = 'America/Argentina/Buenos_Aires';

const fmtInt = (n: number) => n.toLocaleString('es-AR');
const pctOf = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
const fmtStepDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-AR', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: AR_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
// "mié, 16 dic, 10:00": reloj de 24 h, así entra en la columna angosta sin cortarse.
const fmtVisit = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { timeZone: AR_TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fmtHour = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { timeZone: AR_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// "Sábado 12 de diciembre" (la fecha del encabezado).
const fmtToday = (key: string) => {
  const s = new Date(`${key}T12:00:00Z`).toLocaleDateString('es-AR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const PREV_TEXT: Record<Range, string> = { '7': 'los 7 días anteriores', '30': 'los 30 días anteriores', all: '' };

/** Visitas de lo que queda de la semana que se listan (en el celular, las primeras 3). */
const WEEK_LIST = 5;
const WEEK_LIST_MOBILE = 3;
const DAY_MS = 86_400_000;
const dayLabel = (key: string) => {
  const d = new Date(`${key}T12:00:00Z`);
  return {
    weekday: d.toLocaleDateString('es-AR', { timeZone: 'UTC', weekday: 'short' }).replace('.', ''),
    day: d.getUTCDate(),
  };
};

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const IconWhatsApp = () => <svg {...iconProps}><path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20.5l1.7-5.2A8.5 8.5 0 1 1 21 11.5Z" /></svg>;
const IconPhone = () => <svg {...iconProps}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" /></svg>;
const IconMail = () => <svg {...iconProps}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>;

const openBtn = 'inline-flex items-center justify-center min-h-[44px] sm:min-h-9 px-3 rounded-lg border border-gray-200 bg-white text-[13px] font-semibold text-gray-900 hover:bg-gray-100 disabled:opacity-60 transition-colors';
const sinResponderLink = 'inline-flex items-center min-h-[44px] sm:min-h-0 rounded-md hover:ring-1 hover:ring-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700';
const pasoLink = 'inline-flex items-center min-h-[44px] sm:min-h-0 rounded-md hover:ring-1 hover:ring-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700';
const linkBtn = 'inline-flex items-center min-h-[44px] sm:min-h-0 text-left font-semibold text-gray-900 hover:underline disabled:opacity-60';

// El servidor entrega el tablero ya armado (initialData); acá solo se vuelve a pedir
// al cambiar el período (solo lo que depende de él), después de agendar una visita,
// o al volver con atrás/adelante a una página vieja (renderedAt). Un initialData
// nuevo no pisa lo que el usuario eligió.
export default function TableroView({ initialData, initialError = null, renderedAt }: {
  initialData: TableroData | null;
  initialError?: string | null;
  /** Cuándo armó el servidor la página (Date.now()). */
  renderedAt?: number;
}) {
  const toast = useToast();
  const [range, setRange] = useState<Range>(initialData?.range ?? '30');
  const [data, setData] = useState<TableroData | null>(initialData);
  const [loadError, setLoadError] = useState(initialError ?? '');
  const [opening, setOpening] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  // Visita que se está marcando (Se hizo / No vino).
  const [closingVisit, setClosingVisit] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // Lo último que se pidió (o vino del servidor): período y recarga.
  const pedido = useRef({ range: initialData?.range ?? '30', reload: 0 });
  useStaleReload(renderedAt, () => setReload((n) => n + 1));

  useEffect(() => {
    const antes = pedido.current;
    if (antes.range === range && antes.reload === reload) return;
    // Solo cambió el período: se pide lo que depende de él y se suma a lo que ya está.
    const soloPeriodo = antes.reload === reload;
    pedido.current = { range, reload };
    let cancelled = false;
    const qs = new URLSearchParams({ range, ...(soloPeriodo ? { parte: 'periodo' } : {}) });
    // Si no se pudo cambiar el período, la pestaña vuelve al que está pintado (los números y la pestaña coinciden).
    const fallo = (msg: string) => {
      if (cancelled) return;
      if (soloPeriodo) {
        pedido.current = { range: antes.range, reload };
        setRange(antes.range);
      }
      setLoadError(msg);
    };
    fetch(`/api/admin/empresa/tablero?${qs}`)
      .then(async (res) => {
        if (res.status === 401) { window.location.href = '/admin/login'; return; }
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) { fallo(body.error ?? 'No se pudo cargar el tablero.'); return; }
        setData((d) => (soloPeriodo && d ? { ...d, ...(body as TableroPeriodo) } : (body as TableroData)));
        setLoadError('');
      })
      .catch(() => fallo('No se pudo cargar el tablero. Probá de nuevo en un rato.'));
    return () => { cancelled = true; };
  }, [range, reload]);

  // Entra al proyecto y va a la pantalla pedida.
  const openProject = async (projectId: string, href: string, key: string) => {
    setOpening(key);
    try {
      await openProjectAndGo(projectId, href);
    } catch {
      setOpening(null);
      toast('No se pudo entrar a ese proyecto.', 'error');
    }
  };

  // Marca una visita que ya pasó: sale de la lista enseguida y se actualiza acá lo que
  // cambia (realizadas del período, la semana). Solo se vuelve a pedir el tablero si hay
  // más por cerrar que no se ven. Si falla, todo vuelve como estaba.
  const closeVisit = async (v: Visit, estado: 'realizada' | 'no_vino') => {
    if (!data) return;
    const before = data;
    const hayMas = data.porCerrarTotal > data.porCerrar.length;
    const enPeriodo = data.range === 'all' || Date.parse(v.start) >= Date.parse(data.now) - Number(data.range) * DAY_MS;
    setClosingVisit(v.id);
    setData({
      ...data,
      porCerrar: data.porCerrar.filter((x) => x.id !== v.id),
      porCerrarTotal: Math.max(0, data.porCerrarTotal - 1),
      totals: { ...data.totals, visitsDone: data.totals.visitsDone + (estado === 'realizada' && enPeriodo ? 1 : 0) },
      // En la semana: la realizada sigue contando en su día; la que no vino, no.
      weekVisits: estado === 'realizada'
        ? data.weekVisits.map((x) => (x.id === v.id ? { ...x, status: 'realizada' } : x))
        : data.weekVisits.filter((x) => x.id !== v.id),
    });
    try {
      const res = await fetch(`/api/admin/whatsapp-bot/visitas/${v.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body && typeof body.error === 'string' && body.error.trim() ? body.error : 'No se pudo marcar la visita.');
      }
      toast(estado === 'realizada' ? 'Visita marcada como realizada.' : 'Visita marcada como "no vino".', 'success');
      if (hayMas) setReload((n) => n + 1);
    } catch (e) {
      setData((d) => (d === null ? d : { ...d, porCerrar: before.porCerrar, porCerrarTotal: before.porCerrarTotal, totals: { ...d.totals, visitsDone: before.totals.visitsDone }, weekVisits: before.weekVisits }));
      toast(e instanceof Error && e.message !== 'Failed to fetch' ? e.message : 'No se pudo marcar la visita.', 'error');
    } finally {
      setClosingVisit(null);
    }
  };

  const t = data?.totals;
  // El período de los números que se ven (la pestaña puede ir adelante mientras carga el nuevo).
  const shown: Range = data?.range ?? range;
  const cargando = !!data && range !== data.range;
  // Las de hoy que todavía no terminaron, y las que ya se marcaron como hechas; las que
  // terminaron sin marcar están en "Visitas por cerrar".
  const todayVisits = data
    ? data.weekVisits.filter((v) => dayKey(v.start) === data.week.today && (v.status === 'realizada' || Date.parse(v.end) > Date.parse(data.now)))
    : [];

  // Lo que queda de la semana, sin las de hoy (esas están en "Para hacer hoy") ni las de días que ya pasaron.
  const restOfWeek = data ? data.weekVisits.filter((v) => dayKey(v.start) > data.week.today && v.status !== 'realizada') : [];
  const later = data?.later ?? [];
  const failed = new Set(data?.visitorsFailed ?? []);

  // Cada visita lleva a la agenda de visitas de la empresa.
  const visitRow = (v: Visit, label: string, className = '') => (
    <li key={v.id} className={className}>
      <Link href="/admin/visitas" className="flex items-center justify-between gap-3 py-2.5 min-h-[44px] -mx-2 px-2 rounded-lg hover:bg-gray-50">
        <span className="min-w-0 flex flex-col">
          <span className="text-sm font-medium text-gray-900">{label}</span>
          <span className="text-[13px] text-gray-600 truncate">{v.projectName}{v.name ? ` · ${v.name}` : ''}</span>
        </span>
        <span className="shrink-0"><Badge tone={v.status === 'confirmada' ? 'ok' : 'neutral'}>{v.status === 'confirmada' ? 'Confirmada' : v.status === 'realizada' ? 'Se hizo' : 'Agendada'}</Badge></span>
      </Link>
    </li>
  );

  // "Sin responder" lleva a Consultas con ese filtro (proyecto o responsable).
  const sinResponder = (n: number, href: string) => n > 0
    ? <Link href={href} aria-label={`${fmtInt(n)} sin responder: ver en Consultas`} className={sinResponderLink}><Badge tone="new">{fmtInt(n)}</Badge></Link>
    : <Badge tone="neutral">0</Badge>;
  const respHref = (userId: string | null) => `/admin/consultas?status=nuevo&responsable=${userId ?? 'sin'}`;
  const projHref = (id: string) => `/admin/consultas?status=nuevo&project=${id}`;
  const visitorsCell = (p: { id: string; visitors: number }) => (failed.has(p.id) ? <span title="No se pudieron leer los visitantes de este proyecto">—</span> : fmtInt(p.visitors));

  return (
    <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]">
      <main className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-8 flex flex-col gap-5">
        <PrimerosPasos datos={initialData?.primerosPasos} />
        <PageHeader
          size="screen"
          hideTitle
          title="Tablero"
          description={data ? `${fmtToday(data.week.today)} · ${data.company.name}` : undefined}
          actions={data && (
            <>
              <div className="[&_button]:min-h-[44px] sm:[&_button]:min-h-[36px]">
                <SegmentedTabs<Range> label="Período" value={range} options={RANGES} onChange={setRange} />
              </div>
              <button type="button" onClick={() => setScheduling(true)} className={btnPrimary}>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
                Agendar visita
              </button>
            </>
          )}
        />

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && t && (
          <div aria-busy={cargando || undefined} className={`flex flex-col gap-5 transition-opacity ${cargando ? 'opacity-60' : ''}`}>
            {/* Dos columnas en escritorio (izquierda: para hacer y embudo; derecha: semana y origen).
                En el celular las columnas se disuelven (contents) y el orden lo da order-*. */}
            <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
              <div className="contents lg:flex lg:flex-col lg:gap-5 lg:flex-1 lg:min-w-0">
                {/* Lo urgente primero */}
                <div className="order-1 min-w-0">
                  <Card padded={false}>
                    <div className="border-b border-gray-100 px-4 sm:px-5 py-4 flex flex-col gap-0.5">
                      <h2 className="m-0 text-[15px] font-semibold text-gray-900">Para hacer hoy</h2>
                      <p className="m-0 text-[13px] text-gray-600">Lo urgente primero: cada consulta sin respuesta se enfría.</p>
                    </div>

                    {/* Cuántas hay de cada cosa, cada una al filtro de Consultas que muestra exactamente esas. */}
                    <div className="px-4 sm:px-5 py-2 flex items-center gap-x-3 gap-y-1 flex-wrap text-xs font-medium uppercase tracking-[0.04em] text-gray-500 bg-gray-50 border-b border-gray-100">
                      Responder y seguir
                      {(t.uncontacted > 0 || data.pasos.vencidos > 0 || data.pasos.paraHoy > 0) && (
                        <span className="sm:ml-auto flex items-center gap-1.5 flex-wrap normal-case tracking-normal">
                          {t.uncontacted > 0 && (
                            <Link href="/admin/consultas?status=nuevo" className={sinResponderLink}><Badge tone="new">{fmtInt(t.uncontacted)} sin responder</Badge></Link>
                          )}
                          {data.pasos.vencidos > 0 && (
                            <Link href="/admin/consultas?paso=vencido" className={pasoLink}><Badge tone="danger">{fmtInt(data.pasos.vencidos)} con paso vencido</Badge></Link>
                          )}
                          {data.pasos.paraHoy > 0 && (
                            <Link href="/admin/consultas?paso=hoy" className={sinResponderLink}><Badge tone="warn">{fmtInt(data.pasos.paraHoy)} para hoy</Badge></Link>
                          )}
                        </span>
                      )}
                    </div>
                    {data.attention.length === 0 && <p className="m-0 px-4 sm:px-5 py-4 text-sm text-gray-600 border-b border-gray-100">No hay consultas para responder ni próximos pasos vencidos.</p>}
                    <ul className="m-0 p-0 list-none">
                      {data.attention.map((l) => {
                        const wa = waLink(l.phone);
                        const meta = [l.projectName, l.unitName, sourceLabel(l.source)].filter(Boolean).join(' · ');
                        // Sin responder: cuánto hace que llegó. Ya respondida: está por el próximo paso.
                        const sinResp = l.status === 'nuevo';
                        const vencido = l.nextStepAt !== null && l.nextStepAt < data.week.today;
                        const estado = sinResp ? (
                          <Badge tone={l.ageDays >= UNANSWERED_ALERT_DAYS ? 'danger' : 'new'} dot={l.ageDays >= UNANSWERED_ALERT_DAYS}>
                            Sin responder · {l.ageDays === 0 ? 'hoy' : `${l.ageDays} ${l.ageDays === 1 ? 'día' : 'días'}`}
                          </Badge>
                        ) : (
                          <Badge tone={vencido ? 'danger' : 'warn'} dot={vencido}>{vencido ? 'Paso vencido' : 'Paso para hoy'}</Badge>
                        );
                        return (
                          <li key={l.id} className="flex items-start sm:items-center gap-3 flex-wrap px-4 sm:px-5 py-3 border-b border-gray-100">
                            <Avatar name={l.name} email={l.email} tone="amber" />
                            {/* En el celular el texto toma la línea entera (la pastilla y los botones bajan): si no, con
                                pastilla y botones cortos, entraban en la misma línea y el texto quedaba de una letra de ancho. */}
                            <Link href={`/admin/consultas?consulta=${l.id}`} className="flex-1 min-w-[calc(100%-3.5rem)] sm:min-w-[220px] flex flex-col gap-px">
                              {/* En el celular el estado va arriba del nombre: abajo solo entran los botones. */}
                              <span className="sm:hidden mb-1">{estado}</span>
                              <span className="text-sm font-medium text-gray-900 break-words">
                                {l.name || 'Sin nombre'}
                                {(l.phone || l.email) && <span className="font-normal text-gray-500"> · {[l.phone, l.email].filter(Boolean).join(' · ')}</span>}
                              </span>
                              <span className="text-[13px] text-gray-600 break-words">{meta}</span>
                              <span className="text-[13px] text-gray-600 break-words">
                                {l.assignedName ? <>A cargo de <span className="text-gray-800">{l.assignedName}</span></> : 'Sin responsable'}
                              </span>
                              {(l.nextStep || l.nextStepAt) && (
                                <span className="text-[13px] text-gray-800 break-words">
                                  {l.nextStep ?? 'Próximo paso'}
                                  {l.nextStepAt && (
                                    <span className={vencido ? 'font-medium text-red-700' : 'text-gray-600'}>
                                      {' · '}{vencido ? `venció el ${fmtStepDay(l.nextStepAt)}` : l.nextStepAt === data.week.today ? 'para hoy' : `para el ${fmtStepDay(l.nextStepAt)}`}
                                    </span>
                                  )}
                                </span>
                              )}
                            </Link>
                            <div className="w-full sm:w-auto pl-11 sm:pl-0 flex items-center gap-3">
                              <span className="hidden sm:inline-flex">{estado}</span>
                              <div className="flex items-center gap-1.5">
                                {wa && <IconButton label="WhatsApp" href={wa}><IconWhatsApp /></IconButton>}
                                {l.phone && <IconButton label="Llamar" href={`tel:${l.phone.replace(/[^\d+]/g, '')}`}><IconPhone /></IconButton>}
                                {l.email && <IconButton label="Escribir mail" href={`mailto:${l.email}`}><IconMail /></IconButton>}
                                <Link href={`/admin/consultas?consulta=${l.id}`} className={openBtn}>Abrir</Link>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="px-4 sm:px-5 pt-2.5 pb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.04em] text-gray-500 bg-gray-50 border-b border-gray-100">
                      Visitas de hoy <span className="tabular-nums">{fmtInt(todayVisits.length)}</span>
                    </div>
                    {todayVisits.length === 0
                      ? <p className="m-0 px-4 sm:px-5 py-3 text-sm text-gray-600">No hay visitas para hoy.</p>
                      : <ul className="m-0 px-4 sm:px-5 list-none divide-y divide-gray-100">{todayVisits.map((v) => visitRow(v, fmtHour(v.start)))}</ul>}

                    {data.porCerrarTotal > 0 && (
                      <>
                        <div className="px-4 sm:px-5 pt-2.5 pb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.04em] text-gray-500 bg-gray-50 border-y border-gray-100">
                          Visitas por cerrar <span className="tabular-nums">{fmtInt(data.porCerrarTotal)}</span>
                          <span className="hidden sm:inline normal-case tracking-normal font-normal text-gray-500">· ya pasaron, ¿cómo salieron?</span>
                          {data.porCerrarTotal > data.porCerrar.length && (
                            <Link href="/admin/visitas" className="ml-auto inline-flex items-center min-h-[44px] sm:min-h-0 whitespace-nowrap normal-case tracking-normal text-[13px] font-semibold text-brand-700 hover:underline">
                              Ver todas
                            </Link>
                          )}
                        </div>
                        <ul aria-label="Visitas por cerrar" className="m-0 px-4 sm:px-5 list-none divide-y divide-gray-100">
                          {data.porCerrar.map((v) => {
                            const label = `${v.name ?? 'Sin nombre'}, ${fmtVisit(v.start)}`;
                            return (
                              <li key={v.id} className="flex items-center justify-between gap-3 flex-wrap py-2.5">
                                <span className="min-w-0 flex flex-col">
                                  <span className="text-sm font-medium text-gray-900">{fmtVisit(v.start)}</span>
                                  <span className="text-[13px] text-gray-600 truncate">{v.projectName}{v.name ? ` · ${v.name}` : ''}</span>
                                </span>
                                <span className="flex items-center gap-1.5">
                                  <button type="button" disabled={closingVisit !== null} onClick={() => closeVisit(v, 'realizada')} aria-label={`Se hizo: ${label}`} className={openBtn}>Se hizo</button>
                                  <button type="button" disabled={closingVisit !== null} onClick={() => closeVisit(v, 'no_vino')} aria-label={`No vino: ${label}`} className={openBtn}>No vino</button>
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </>
                    )}
                  </Card>
                </div>

                <div className="order-4 min-w-0">
                  <Card padded={false}>
                    <div className="px-4 sm:px-5 py-4 border-b border-gray-100 flex flex-col gap-0.5">
                      <h2 className="m-0 text-[15px] font-semibold text-gray-900">De la consulta a la venta</h2>
                      <p className="m-0 text-[13px] text-gray-600">{RANGE_TEXT[shown]} · dónde se pierden las consultas en el camino.</p>
                    </div>
                    <div className="px-4 sm:px-5 py-4 flex flex-col gap-3.5">
                      {data.funnel.map((s, i) => {
                        const prev = i > 0 ? data.funnel[i - 1].count : 0;
                        const hint = i > 0 ? `${prev > 0 ? Math.round((s.count / prev) * 100) : 0} % del paso anterior` : '';
                        return (
                          <div key={s.key} className="grid grid-cols-[1fr_auto] sm:grid-cols-[130px_1fr_48px_150px] items-center gap-x-3 gap-y-1">
                            <span className="text-sm text-gray-900">{s.label}</span>
                            <span className="sm:order-3 text-sm font-semibold text-gray-900 tabular-nums text-right">{fmtInt(s.count)}</span>
                            <div className="col-span-2 sm:col-span-1 sm:order-2"><ProgressBar value={s.pct} max={100} /></div>
                            <span className="col-span-2 sm:col-span-1 sm:order-4 text-xs text-gray-600">{hint}</span>
                          </div>
                        );
                      })}
                      {data.previo && (() => {
                        // Ventas: las que se cerraron dentro de cada período. Contar las consultas de cada período que hoy
                        // están cerradas ponía en desventaja al actual (las anteriores tuvieron más tiempo para cerrarse).
                        const items = [
                          { label: 'consultas', ahora: t.leads, antes: data.previo.leads },
                          { label: 'ventas cerradas', ahora: data.cerradas, antes: data.previo.closed },
                        ];
                        return (
                          <p data-previo="" className="m-0 border-t border-gray-100 pt-3 text-[13px] text-gray-600">
                            Contra {PREV_TEXT[shown]}:{' '}
                            {items.map((it, i) => {
                              const c = cambioPct(it.ahora, it.antes);
                              return (
                                <span key={it.label}>
                                  {i > 0 && ' · '}
                                  {it.label}{' '}
                                  {c && <span className={`font-semibold ${c.tone === 'up' ? 'text-brand-700' : c.tone === 'down' ? 'text-red-700' : 'text-gray-900'}`}>{c.text}</span>}
                                  <span className="tabular-nums"> ({fmtInt(it.antes)} → {fmtInt(it.ahora)})</span>
                                </span>
                              );
                            })}
                          </p>
                        );
                      })()}
                      <p data-visitantes="" className={`m-0 text-[13px] text-gray-600 ${data.previo ? '' : 'border-t border-gray-100 pt-3'}`}>
                        {t.visitors > 0
                          ? <>{fmtInt(t.visitors)} {t.visitors === 1 ? 'visitante' : 'visitantes'} del sitio · {fmtInt(t.fromSite)} {t.fromSite === 1 ? 'consultó' : 'consultaron'} desde el sitio ({Math.min(100, Math.round((t.fromSite / t.visitors) * 100))} %)</>
                          : 'Todavía no hay visitantes del sitio en este período.'}
                        {failed.size > 0 && <> · No se pudieron leer los visitantes de {failed.size === 1 ? 'un proyecto' : `${failed.size} proyectos`}.</>}
                      </p>
                    </div>
                  </Card>
                </div>
              </div>

              <div className="contents lg:flex lg:flex-col lg:gap-5 lg:w-[340px] lg:shrink-0">
                <div className="order-2 min-w-0">
                  <Card padded={false}>
                    <div className="px-4 sm:px-5 py-4"><CardHeader title="Esta semana" /></div>
                    <div className="px-4 sm:px-5 pb-4 flex flex-col gap-3">
                      <div className="grid grid-cols-7 gap-1">
                        {data.week.days.map((d) => {
                          const { weekday, day } = dayLabel(d);
                          const n = data.weekVisits.filter((v) => dayKey(v.start) === d).length;
                          const today = d === data.week.today;
                          return (
                            <div key={d} className={`flex flex-col items-center gap-0.5 rounded-lg py-2 border ${today ? 'border-brand-700 bg-brand-50' : 'border-gray-200'}`}>
                              <span className="text-[11px] text-gray-600">{weekday}</span>
                              <span className="text-sm font-semibold text-gray-900 tabular-nums">{day}</span>
                              <span className={`text-[11px] tabular-nums ${n > 0 ? 'font-semibold text-brand-700' : 'text-gray-400'}`}>{n > 0 ? n : '·'}</span>
                            </div>
                          );
                        })}
                      </div>
                      {restOfWeek.length === 0
                        ? <p className="m-0 text-[13px] text-gray-600">{data.weekVisits.length === 0 ? 'Sin visitas agendadas esta semana.' : 'No quedan más visitas esta semana.'}</p>
                        : (
                          <ul aria-label="Lo que queda de la semana" className="m-0 p-0 list-none divide-y divide-gray-100">
                            {restOfWeek.slice(0, WEEK_LIST).map((v, i) => visitRow(v, fmtVisit(v.start), i >= WEEK_LIST_MOBILE ? 'hidden sm:block' : ''))}
                          </ul>
                        )}
                      {later.length > 0 && (
                        <div className="hidden sm:flex flex-col gap-1 border-t border-gray-100 pt-3">
                          <h3 className="m-0 text-xs font-medium uppercase tracking-[0.04em] text-gray-500">Más adelante</h3>
                          <ul className="m-0 p-0 list-none divide-y divide-gray-100">{later.map((v) => visitRow(v, fmtVisit(v.start)))}</ul>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-3 flex-wrap border-t border-gray-100 pt-3">
                        <p className="m-0 text-xs text-gray-500">{fmtInt(t.upcomingVisits)} {t.upcomingVisits === 1 ? 'visita próxima' : 'visitas próximas'} · {fmtInt(t.visitsDone)} {t.visitsDone === 1 ? 'realizada' : 'realizadas'} en el período</p>
                        <Link href="/admin/visitas" className="inline-flex items-center min-h-[44px] sm:min-h-0 text-[13px] font-semibold text-brand-700 hover:underline">Ver agenda</Link>
                      </div>
                    </div>
                  </Card>
                </div>

                <div className="order-3 min-w-0">
                  <Card padded={false}>
                    <div className="px-4 sm:px-5 py-4 flex flex-col gap-0.5">
                      <h2 className="m-0 text-[15px] font-semibold text-gray-900">De dónde llegan las consultas</h2>
                      <p className="m-0 text-[13px] text-gray-600">{RANGE_TEXT[shown]} · {fmtInt(t.leads)} {t.leads === 1 ? 'consulta' : 'consultas'}</p>
                    </div>
                    <div className="px-4 sm:px-5 pb-5">
                      {data.origenes.length === 0
                        ? <p className="m-0 text-[13px] text-gray-600">Todavía no llegaron consultas en este período.</p>
                        : (
                          <ul aria-label="Consultas por origen" className="m-0 p-0 list-none flex flex-col gap-3">
                            {data.origenes.map((o) => (
                              <li key={o.label} className="flex flex-col gap-1.5">
                                <div className="flex items-baseline justify-between gap-3">
                                  <span className="text-sm text-gray-900">{o.label}</span>
                                  <span className="text-[13px] text-gray-600 tabular-nums">
                                    <span className="font-semibold text-gray-900">{fmtInt(o.count)}</span> · {pctOf(o.count, t.leads)} %
                                  </span>
                                </div>
                                <ProgressBar value={o.count} max={t.leads} />
                              </li>
                            ))}
                          </ul>
                        )}
                    </div>
                  </Card>
                </div>
              </div>
            </div>

            {data.respuesta && (
              <Card padded={false}>
                <div className="px-4 sm:px-5 py-4 border-b border-gray-100 flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <h2 className="m-0 text-[15px] font-semibold text-gray-900">Tiempo de respuesta</h2>
                    <p className="m-0 text-[13px] text-gray-600">{RANGE_TEXT[shown]} · cuánto tardan en sacar una consulta de Nuevo</p>
                  </div>
                  {data.respuesta.medianaMs !== null && (
                    <p className="m-0 text-[13px] text-gray-600">
                      Típico de la empresa: <span className="text-sm font-semibold text-gray-900">{fmtDuracion(data.respuesta.medianaMs)}</span>
                    </p>
                  )}
                </div>
                <div className="sm:px-1">
                  <ResponsiveTable
                    rows={data.respuesta.filas}
                    rowKey={(f) => f.userId ?? 'sin-asignar'}
                    empty={<p className="m-0 px-5 py-4 text-sm text-gray-600">Todavía no hay consultas respondidas en este período.</p>}
                    columns={[
                      { key: 'name', header: 'Persona', cell: (f) => <span className={f.userId ? 'text-gray-900' : 'text-gray-600'}>{f.name}</span> },
                      { key: 'respondidas', header: 'Respondidas', className: 'tabular-nums', cell: (f) => (f.userId ? fmtInt(f.respondidas) : '—') },
                      { key: 'mediana', header: 'Tiempo típico', className: 'tabular-nums', cell: (f) => (f.medianaMs !== null ? fmtDuracion(f.medianaMs) : '—') },
                      { key: 'dia', header: 'En el día', className: 'tabular-nums', cell: (f) => (f.respondidas ? `${Math.round((f.enElDia / f.respondidas) * 100)} %` : '—') },
                      { key: 'sin', header: 'Sin responder hoy', cell: (f) => sinResponder(f.sinResponder, respHref(f.userId)) },
                    ]}
                    // En el celular, una fila compacta por persona (antes, una tarjeta de 5 renglones).
                    card={(f) => {
                      const detalle = [
                        f.userId ? `${fmtInt(f.respondidas)} ${f.respondidas === 1 ? 'respondida' : 'respondidas'}` : null,
                        f.medianaMs !== null ? `típico ${fmtDuracion(f.medianaMs)}` : null,
                        f.respondidas > 0 ? `${Math.round((f.enElDia / f.respondidas) * 100)} % en el día` : null,
                      ].filter(Boolean).join(' · ');
                      return (
                        <div className="rounded-xl border border-gray-200 bg-white px-3.5 py-3 flex items-center justify-between gap-3">
                          <span className="min-w-0 flex flex-col gap-0.5">
                            <span className={`text-sm font-semibold ${f.userId ? 'text-gray-900' : 'text-gray-600'}`}>{f.name}</span>
                            <span className="text-[13px] text-gray-600">{detalle || (f.userId ? 'Ninguna respondida en el período' : 'Consultas sin responsable')}</span>
                          </span>
                          {f.sinResponder > 0 && (
                            <Link href={respHref(f.userId)} className={`${sinResponderLink} shrink-0`}><Badge tone="new">{fmtInt(f.sinResponder)} sin responder</Badge></Link>
                          )}
                        </div>
                      );
                    }}
                  />
                </div>
              </Card>
            )}

            <Card padded={false}>
              <div className="px-4 sm:px-5 py-4 border-b border-gray-100 flex flex-col gap-0.5">
                <h2 className="m-0 text-[15px] font-semibold text-gray-900">Proyectos</h2>
                <p className="m-0 text-[13px] text-gray-600">{RANGE_TEXT[shown]} · visitantes y consultas del período; lo demás, al día de hoy</p>
              </div>
              <div className="sm:px-1">
                <ResponsiveTable
                  rows={data.projects}
                  rowKey={(p) => p.id}
                  empty={<p className="m-0 px-5 py-4 text-sm text-gray-600">Todavía no hay proyectos.</p>}
                  columns={[
                    {
                      key: 'name', header: 'Proyecto',
                      cell: (p) => (
                        <span className="flex items-center gap-2 flex-wrap">
                          <button type="button" disabled={opening !== null} onClick={() => openProject(p.id, '/admin', `proyecto-${p.id}`)} className={linkBtn}>
                            {opening === `proyecto-${p.id}` ? 'Abriendo…' : p.name}
                          </button>
                          {!p.published && <Badge>Borrador</Badge>}
                        </span>
                      ),
                    },
                    { key: 'visitors', header: 'Visitantes', className: 'tabular-nums', cell: visitorsCell },
                    { key: 'leads', header: 'Consultas', className: 'tabular-nums', cell: (p) => fmtInt(p.leads) },
                    { key: 'uncontacted', header: 'Sin responder', cell: (p) => sinResponder(p.uncontacted, projHref(p.id)) },
                    { key: 'visits', header: 'Visitas próximas', className: 'tabular-nums', cell: (p) => fmtInt(p.upcomingVisits) },
                    {
                      key: 'sold', header: 'Vendidas', className: 'min-w-[140px]',
                      cell: (p) => p.unitsTotal
                        ? <span className="flex items-center gap-2"><span className="w-16"><ProgressBar value={p.unitsSold} max={p.unitsTotal} /></span><span className="text-[13px] tabular-nums text-gray-700">{fmtInt(p.unitsSold)} / {fmtInt(p.unitsTotal)}</span></span>
                        : <span className="text-[13px] text-gray-500">Sin unidades</span>,
                    },
                  ]}
                  // En el celular, compacta: nombre, los números en una línea y lo vendido (antes, 6 renglones).
                  card={(p) => (
                    <div className="rounded-xl border border-gray-200 bg-white px-3.5 py-3 flex flex-col gap-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button type="button" disabled={opening !== null} onClick={() => openProject(p.id, '/admin', `proyecto-${p.id}`)} className={linkBtn}>
                          {opening === `proyecto-${p.id}` ? 'Abriendo…' : p.name}
                        </button>
                        {!p.published && <Badge>Borrador</Badge>}
                        {p.uncontacted > 0 && (
                          <Link href={projHref(p.id)} className={`${sinResponderLink} ml-auto`}><Badge tone="new">{fmtInt(p.uncontacted)} sin responder</Badge></Link>
                        )}
                      </div>
                      <p className="m-0 text-[13px] text-gray-600">
                        {failed.has(p.id) ? '—' : fmtInt(p.visitors)} visitantes · {fmtInt(p.leads)} {p.leads === 1 ? 'consulta' : 'consultas'} · {fmtInt(p.upcomingVisits)} {p.upcomingVisits === 1 ? 'visita próxima' : 'visitas próximas'}
                      </p>
                      {p.unitsTotal > 0 && (
                        <span className="flex items-center gap-2 text-[13px] text-gray-700">
                          <span className="w-20"><ProgressBar value={p.unitsSold} max={p.unitsTotal} /></span>
                          <span className="tabular-nums">{fmtInt(p.unitsSold)} / {fmtInt(p.unitsTotal)} vendidas</span>
                        </span>
                      )}
                    </div>
                  )}
                />
              </div>
            </Card>
          </div>
        )}
      </main>
      {data && (
        <ScheduleVisitSheet
          open={scheduling} projects={data.projects}
          onClose={() => setScheduling(false)}
          onScheduled={() => { setScheduling(false); setReload((n) => n + 1); }}
        />
      )}
    </div>
  );
}

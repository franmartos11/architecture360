'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { companySignals, contactLink, OVERVIEW_DAYS, type CompanySignal } from '@/lib/platform-overview';
import { Badge, Card, CardHeader, IconButton, screenLeadClass, ProgressBar, btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import ResponsiveTable from '@/components/admin/ResponsiveTable';
import Sheet from '@/components/admin/Sheet';
import { usePlatformData, useLastSignIns, type PlatformInitial } from '../_lib/use-platform-data';
import { usePlatformActions } from '../_lib/use-platform-actions';
import type { CompanyRow } from '../_lib/types';
import { AR_TZ, SIGNAL_TONE, STATUS_TEXT, STATUS_TONE, daysLabel, fmtUsd, plural, signalLabel } from '../_lib/format';

const rowBtn = `${btnSecondary} !min-h-[44px] sm:!min-h-9 !px-3`;
const rowBtnPrimary = `${btnPrimary} !min-h-[44px] sm:!min-h-9 !px-3`;



type Filter = 'all' | CompanySignal;
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'inactive', label: 'Sin ingresar +30 d' },
  { id: 'quiet', label: 'Sin consultas' },
  { id: 'full', label: 'Cupo lleno' },
  { id: 'uncontacted', label: 'Sin contactar' },
];

interface Row {
  company: CompanyRow;
  leads30: number;
  uncontacted: number;
  days: number | null;
  signals: CompanySignal[];
  ai: number | null;
}

function KpiTile({ label, value, hint, warn = false }: { label: string; value: React.ReactNode; hint?: React.ReactNode; warn?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 sm:p-5 flex flex-col gap-1.5 min-w-0 ${warn ? 'border-amber-200 bg-amber-50' : 'border-gray-200 bg-white'}`}>
      <span className={`text-xs ${warn ? 'text-amber-800 font-semibold' : 'text-gray-700'}`}>{label}</span>
      <span className="text-[26px] sm:text-[30px] leading-none font-semibold text-gray-900 break-words">{value}</span>
      {hint && <span className="text-xs text-gray-600">{hint}</span>}
    </div>
  );
}

function WriteButton({ company }: { company: CompanyRow }) {
  const link = contactLink(company.adminNotes, company.requestedBy?.email ?? null);
  if (!link) return null;
  return (
    <IconButton label={`Escribir a ${company.name}`} href={link.href}>
      {link.kind === 'whatsapp' ? (
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.7-5.2A8.5 8.5 0 1 1 21 12z" /></svg>
      ) : (
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
      )}
    </IconButton>
  );
}

function CupoCell({ company }: { company: CompanyRow }) {
  const full = company.maxProjects > 0 && company.projectCount >= company.maxProjects;
  if (company.maxProjects <= 0) return <span className="text-gray-500">—</span>;
  return (
    <div className="flex items-center gap-2.5 min-w-[120px]">
      <div className="w-16 shrink-0"><ProgressBar value={company.projectCount} max={company.maxProjects} tone={full ? 'warn' : 'default'} /></div>
      <span className="text-sm text-gray-900 whitespace-nowrap">{company.projectCount} / {company.maxProjects}</span>
    </div>
  );
}

/** `renderedAt`: cuándo armó el servidor la página (Date.now()). */
// Un pedido de la plataforma: de cupo, o de una prueba que quiere pasar a
// cliente (ahí el cupo con el que queda lo elige quien aprueba; por defecto 1).
function QuotaRequestRow({ c, busy, resolve }: { c: CompanyRow; busy: boolean; resolve: (id: string, action: 'approve' | 'dismiss', maxProjects?: number) => void }) {
  const req = c.quotaRequest!;
  const pasar = req.tipo === 'pasar_a_cliente';
  const [cupo, setCupo] = useState(1);
  return (
    <li className="px-5 sm:px-6 py-3 border-t border-gray-100 flex flex-col gap-2">
      <div className="text-sm text-gray-900">
        <Link href={`/admin/plataforma/empresas/${c.id}`} className="font-medium text-gray-900 hover:underline underline-offset-2">{c.name}</Link>
        {pasar ? (
          <> <Badge tone="warn">Pasar a cliente</Badge> <span className="text-gray-600">quiere seguir después de la prueba</span></>
        ) : (
          <span className="text-gray-600"> pide cupo para {plural(req.requestedMax, 'proyecto', 'proyectos')} (hoy {c.maxProjects})</span>
        )}
      </div>
      {req.note && <p className="m-0 text-[13px] text-gray-600">«{req.note}»</p>}
      <div className="flex gap-2 flex-wrap items-center">
        {pasar && (
          <label className="flex items-center gap-2 text-[13px] text-gray-600">
            Cupo
            <input type="number" min={1} step={1} value={cupo} onChange={(e) => setCupo(Math.max(1, Math.floor(Number(e.target.value)) || 1))} className={`${fieldClass} !w-20`} />
          </label>
        )}
        <button type="button" disabled={busy} onClick={() => resolve(req.id, 'approve', pasar ? cupo : undefined)} className={rowBtnPrimary}>{pasar ? 'Pasar a cliente' : 'Aprobar'}</button>
        <button type="button" disabled={busy} onClick={() => resolve(req.id, 'dismiss')} className={rowBtn}>Descartar</button>
      </div>
    </li>
  );
}

export default function Resumen({ initial, renderedAt }: { initial?: PlatformInitial; renderedAt?: number }) {
  const { companies, summary, people, conflicts, aiMonthly, loadError, ready, reload, now } = usePlatformData({ empresas: true, personas: true, conflictos: true, ia: true }, initial, renderedAt);
  const { busy, send, resolveQuotaRequest, enterSupport } = usePlatformActions(reload);
  const [filter, setFilter] = useState<Filter>('all');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newQuota, setNewQuota] = useState('1');
  const [newTrial, setNewTrial] = useState(false);
  const today = (() => {
    // Con la hora del servidor y en hora Argentina: igual en el servidor (UTC) y al hidratar.
    const d = now.toLocaleDateString('es-AR', { timeZone: AR_TZ, weekday: 'long', day: 'numeric', month: 'long' });
    return d.charAt(0).toUpperCase() + d.slice(1);
  })();

  const daysSinceLogin = useLastSignIns(people, now);

  const rows = useMemo<Row[]>(() => {
    const aiBy = new Map((aiMonthly?.companies ?? []).map((x) => [x.id, x.usd]));
    return (companies ?? []).map((company) => {
      const leads30 = company.projects.reduce((n, p) => n + p.leads, 0);
      const uncontacted = company.projects.reduce((n, p) => n + p.uncontacted, 0);
      const days = daysSinceLogin ? daysSinceLogin(company.id) : null;
      // Sin la lista de personas no se sabe el último ingreso: no se marca "sin ingresar".
      const signals = companySignals({
        status: company.status,
        projectCount: company.projectCount,
        maxProjects: company.maxProjects,
        leads30,
        uncontacted,
        daysSinceLogin: daysSinceLogin ? days : 0,
      });
      return { company, leads30, uncontacted, days, signals, ai: aiMonthly ? (aiBy.get(company.id) ?? 0) : null };
    });
  }, [companies, daysSinceLogin, aiMonthly]);

  const pending = (companies ?? []).filter((c) => c.status === 'pending').length;
  const quotaRequests = (companies ?? []).filter((c) => c.quotaRequest);
  const noCompany = (people ?? []).filter((p) => !p.company).length;
  const toResolve = pending + quotaRequests.length + noCompany;

  const toContact = useMemo(
    () => rows.filter((r) => r.company.status === 'approved' && r.signals.includes('inactive'))
      .sort((a, b) => (b.days ?? Infinity) - (a.days ?? Infinity)),
    [rows],
  );

  const counts = useMemo(() => {
    const out: Record<Filter, number> = { all: rows.length, inactive: 0, quiet: 0, full: 0, uncontacted: 0 };
    for (const r of rows) for (const s of r.signals) out[s]++;
    return out;
  }, [rows]);
  const visible = useMemo(() => rows.filter((r) => filter === 'all' || r.signals.includes(filter)), [rows, filter]);

  const createCompany = async () => {
    const quota = Number(newQuota);
    if (!newName.trim() || newQuota.trim() === '' || !Number.isInteger(quota) || quota < 0) return;
    const created = await send('/api/admin/plataforma/empresas', 'POST', { name: newName, maxProjects: quota, ...(newTrial ? { trial: true } : {}) }, 'Empresa creada. Ahora sumale gente.', 'No se pudo crear la empresa.');
    if (created) {
      setCreating(false);
      setNewName('');
      setNewQuota('1');
      setNewTrial(false);
    }
  };

  const companyHref = (id: string) => `/admin/plataforma/empresas/${id}`;
  const linkClass = 'font-medium text-gray-900 hover:underline underline-offset-2';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-x-6 gap-y-3 flex-wrap">
        <div className="min-w-0 flex flex-col gap-1">
          <h1 className="sr-only">Resumen</h1>
          <p suppressHydrationWarning className={screenLeadClass}>{today} · últimos {OVERVIEW_DAYS} días</p>
        </div>
        <button type="button" onClick={() => setCreating(true)} className={`${btnPrimary} max-sm:w-full`}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
          Nueva empresa
        </button>
      </div>

      {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
      {!ready && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

      {ready && companies && summary && (
        <>
          <section aria-label="Cifras" className="grid grid-cols-2 xl:grid-cols-6 gap-3">
            <KpiTile
              label="Empresas activas"
              value={summary.totals.companies.approved}
              hint={[
                summary.totals.companies.pending ? `${summary.totals.companies.pending} pendientes` : '',
                summary.totals.companies.blocked ? `${summary.totals.companies.blocked} bloqueadas` : '',
              ].filter(Boolean).join(' · ') || undefined}
            />
            <KpiTile label="Proyectos publicados" value={summary.totals.published} hint={`de ${summary.totals.projects}`} />
            <KpiTile label={`Consultas ${summary.days} d`} value={summary.totals.leads} />
            <KpiTile label="Sin contactar" value={summary.totals.uncontacted} warn={summary.totals.uncontacted > 0} />
            <KpiTile label="Visitas próximas" value={summary.totals.upcomingVisits} />
            <KpiTile
              label="Pruebas activas"
              value={summary.totals.pruebasActivas}
              hint={summary.totals.vencenEstaSemana ? `${plural(summary.totals.vencenEstaSemana, 'vence', 'vencen')} esta semana` : undefined}
              warn={summary.totals.vencenEstaSemana > 0}
            />
            {aiMonthly && <KpiTile label="IA del mes" value={fmtUsd(aiMonthly.totalUsd)} hint={plural(aiMonthly.responses, 'respuesta', 'respuestas')} />}
          </section>

          <div className="grid gap-4 xl:grid-cols-2 items-start">
            <Card padded={false} className="overflow-hidden">
              <div className="px-5 sm:px-6 pt-5 pb-3 flex flex-col gap-1">
                <CardHeader title="Para resolver" />
                <p className="m-0 text-[13px] text-gray-600">Pedidos que esperan una decisión tuya.</p>
              </div>
              {toResolve === 0 ? (
                <p className="m-0 px-5 sm:px-6 pb-5 text-sm text-gray-600">Nada pendiente.</p>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col">
                  {pending > 0 && (
                    <li className="px-5 sm:px-6 py-3 border-t border-gray-100 flex items-center justify-between gap-3 flex-wrap">
                      <span className="text-sm text-gray-900"><strong className="font-semibold">{plural(pending, 'empresa pendiente', 'empresas pendientes')}</strong> <span className="text-gray-600">de aprobar</span></span>
                      <Link href="/admin/plataforma/empresas?estado=pendientes" className={rowBtn}>Revisar</Link>
                    </li>
                  )}
                  {quotaRequests.map((c) => (
                    <QuotaRequestRow key={c.id} c={c} busy={busy} resolve={resolveQuotaRequest} />
                  ))}
                  {noCompany > 0 && (
                    <li className="px-5 sm:px-6 py-3 border-t border-gray-100 flex items-center justify-between gap-3 flex-wrap">
                      <span className="text-sm text-gray-900"><strong className="font-semibold">{plural(noCompany, 'persona', 'personas')}</strong> <span className="text-gray-600">sin empresa</span></span>
                      <a href="/admin/plataforma/personas?filtro=sin-empresa" className={rowBtn}>Sumar</a>
                    </li>
                  )}
                </ul>
              )}
            </Card>

            <Card padded={false} className="overflow-hidden">
              <div className="px-5 sm:px-6 pt-5 pb-3 flex flex-col gap-1">
                <CardHeader title="Para contactar" action={toContact.length > 0 ? <span className="no-underline">{toContact.length}</span> : undefined} />
                <p className="m-0 text-[13px] text-gray-600">Empresas activas sin ingresar hace más de {OVERVIEW_DAYS} días.</p>
              </div>
              {toContact.length === 0 ? (
                <p className="m-0 px-5 sm:px-6 pb-5 text-sm text-gray-600">Todas entraron en el último mes.</p>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col">
                  {toContact.map(({ company: c, days }) => (
                    <li key={c.id} className="px-5 sm:px-6 py-3 border-t border-gray-100 flex items-center justify-between gap-x-3 gap-y-2 flex-wrap">
                      <div className="min-w-0 flex flex-col">
                        <a href={companyHref(c.id)} className={`${linkClass} text-sm truncate`}>{c.name}</a>
                        <span className="text-xs text-gray-600">{days === null ? 'Nunca ingresó' : `${days} días sin entrar`}</span>
                      </div>
                      <div className="flex items-center gap-2 max-sm:w-full">
                        <WriteButton company={c} />
                        <button type="button" disabled={busy} onClick={() => enterSupport(c, '/admin/tablero')} className={`${rowBtn} max-sm:flex-1`}>Entrar como soporte</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {conflicts.length > 0 && (
            <Link href="/admin/plataforma/empresas#conflictos" className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 flex items-center justify-between gap-3 flex-wrap text-sm text-amber-800 hover:bg-amber-100 transition-colors min-h-[44px]">
              <span><strong className="font-semibold">{plural(conflicts.length, 'conflicto', 'conflictos')} de la migración.</strong> Roles por proyecto que no se pudieron pasar a la empresa.</span>
              <span className="font-semibold underline underline-offset-2">Ver conflictos</span>
            </Link>
          )}

          <Card padded={false} className="overflow-hidden">
            <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <CardHeader title="Todas las empresas" />
                <p className="m-0 text-[13px] text-gray-600">Una fila por empresa con todas sus señales.</p>
              </div>
              <div role="group" aria-label="Filtrar por señal" className="flex gap-2 overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0 sm:flex-wrap pb-1">
                {FILTERS.map((f) => {
                  const on = filter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setFilter(f.id)}
                      className={`shrink-0 inline-flex items-center min-h-[44px] sm:min-h-9 px-3.5 rounded-full border text-[13px] font-medium whitespace-nowrap transition-colors ${on ? 'bg-gray-900 border-gray-900 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-gray-400'}`}
                    >
                      {f.label} · {counts[f.id]}
                    </button>
                  );
                })}
              </div>
            </div>
            <ResponsiveTable
              rows={visible}
              rowKey={(r) => r.company.id}
              empty={<p className="m-0 px-5 sm:px-6 pb-5 text-sm text-gray-600">Ninguna empresa con esa señal.</p>}
              columns={[
                {
                  key: 'name',
                  header: 'Empresa',
                  cell: (r) => (
                    <div className="flex items-center gap-2 flex-wrap">
                      <a href={companyHref(r.company.id)} className={linkClass}>{r.company.name}</a>
                      <Badge tone={STATUS_TONE[r.company.status]}>{STATUS_TEXT[r.company.status]}</Badge>
                    </div>
                  ),
                },
                { key: 'cupo', header: 'Cupo', cell: (r) => <CupoCell company={r.company} /> },
                { key: 'leads', header: `Consultas ${OVERVIEW_DAYS} d`, cell: (r) => r.leads30 },
                {
                  key: 'login',
                  header: 'Último ingreso',
                  cell: (r) => (people ? <span className={r.signals.includes('inactive') ? 'text-red-700' : 'text-gray-700'}>{daysLabel(r.days)}</span> : '—'),
                },
                { key: 'ai', header: 'IA mes', cell: (r) => (r.ai === null ? '—' : r.ai.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) },
                {
                  key: 'signals',
                  header: 'Señales',
                  cell: (r) => (
                    <div className="flex gap-1.5 flex-wrap">
                      {r.signals.map((s) => <Badge key={s} tone={SIGNAL_TONE[s]}>{signalLabel(s, r.uncontacted)}</Badge>)}
                    </div>
                  ),
                },
              ]}
              card={(r) => (
                <a href={companyHref(r.company.id)} className="rounded-xl border border-gray-200 bg-white p-4 flex flex-col gap-2.5 hover:bg-gray-50">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium text-gray-900 text-sm min-w-0 truncate">{r.company.name}</span>
                    <Badge tone={STATUS_TONE[r.company.status]}>{STATUS_TEXT[r.company.status]}</Badge>
                  </span>
                  <CupoCell company={r.company} />
                  <span className="text-xs text-gray-600">
                    {plural(r.leads30, 'consulta', 'consultas')} en {OVERVIEW_DAYS} d
                    {people && <> · ingreso: <span className={r.signals.includes('inactive') ? 'text-red-700' : ''}>{daysLabel(r.days)}</span></>}
                    {r.ai !== null && <> · IA {fmtUsd(r.ai)}</>}
                  </span>
                  {r.signals.length > 0 && (
                    <span className="flex gap-1.5 flex-wrap">
                      {r.signals.map((s) => <Badge key={s} tone={SIGNAL_TONE[s]}>{signalLabel(s, r.uncontacted)}</Badge>)}
                    </span>
                  )}
                </a>
              )}
            />
          </Card>
        </>
      )}

      <Sheet
        open={creating}
        onClose={() => setCreating(false)}
        title="Nueva empresa"
        footer={
          <>
            <button type="button" onClick={() => setCreating(false)} className={btnSecondary}>Cancelar</button>
            <button type="submit" form="nueva-empresa" disabled={busy || !newName.trim()} className={btnPrimary}>Crear</button>
          </>
        }
      >
        <form id="nueva-empresa" aria-label="Nueva empresa" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void createCompany(); }}>
          <p className="m-0 text-sm text-gray-600">{newTrial ? 'Queda en prueba 30 días con un proyecto.' : 'Queda aprobada al instante.'} Después le sumás la gente por mail.</p>
          <label className="flex flex-col gap-1.5 text-sm text-gray-900">
            Nombre
            <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={120} required className={fieldClass} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm text-gray-900">
            Cupo de proyectos
            <input type="number" min={0} step={1} inputMode="numeric" value={newQuota} onChange={(e) => setNewQuota(e.target.value)} required disabled={newTrial} className={fieldClass} />
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-900">
            <input type="checkbox" checked={newTrial} onChange={(e) => setNewTrial(e.target.checked)} />
            En prueba (30 días, un proyecto)
          </label>
        </form>
      </Sheet>
    </div>
  );
}

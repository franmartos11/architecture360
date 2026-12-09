'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { formatRelativeTime } from '@/lib/relativeTime';
import { LEAD_STAGES, LEAD_STAGE_LABELS, type CompanyDashboardNumbers } from '@/lib/company-dashboard';

// Tablero de la empresa (administradores y gestores). Resume consultas,
// visitas, visitantes y unidades de todos los proyectos; cada fila lleva al
// proyecto, que se sigue manejando desde /admin/proyectos.
// Spec: docs/superpowers/specs/2026-12-09-tablero-empresa-design.md

type Range = '7' | '30' | 'all';

interface TableroData extends CompanyDashboardNumbers {
  range: Range;
  company: { name: string; maxProjects: number; projectCount: number };
  attention: { id: string; projectId: string; projectName: string; name: string | null; unitName: string | null; source: string | null; createdAt: string }[];
  upcoming: { id: string; projectId: string; projectName: string; name: string | null; start: string; status: string }[];
}

const RANGES: { id: Range; label: string }[] = [
  { id: '7', label: '7 días' },
  { id: '30', label: '30 días' },
  { id: 'all', label: 'Todo' },
];

const CARD = 'rounded-[14px] border border-gray-200 bg-white p-5 sm:p-6 flex flex-col gap-3';
const SECTION_TITLE = 'm-0 text-base font-semibold text-gray-900';
const ROW_BTN = 'w-full text-left flex items-center justify-between gap-3 py-2.5 px-2 -mx-2 rounded-[10px] hover:bg-gray-50 disabled:opacity-60';

const fmtInt = (n: number) => n.toLocaleString('es-AR');
const fmtPct = (n: number | null) => (n === null ? '—' : `${(n * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`);
const fmtMoney = (currency: string, amount: number) => {
  try {
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(amount);
  } catch {
    return `${currency} ${fmtInt(Math.round(amount))}`;
  }
};
const fmtVisit = (iso: string) =>
  new Date(iso).toLocaleString('es-AR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const SOURCE_LABELS: Record<string, string> = { whatsapp_bot: 'WhatsApp', chat_web: 'Chat del sitio', sitio: 'Sitio', web: 'Sitio' };

function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: boolean }) {
  return (
    <div className={`rounded-[14px] border p-4 flex flex-col gap-1 ${accent ? 'border-amber-200 bg-amber-50' : 'border-gray-200 bg-white'}`}>
      <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</span>
      <span className="text-[28px] leading-none font-semibold text-gray-900 tabular-nums">{value}</span>
      {hint && <span className="text-xs text-gray-600">{hint}</span>}
    </div>
  );
}

export default function TableroPage() {
  const toast = useToast();
  const [range, setRange] = useState<Range>('30');
  const [data, setData] = useState<TableroData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/empresa/tablero?range=${range}`)
      .then(async (res) => {
        if (res.status === 401) { window.location.href = '/admin/login'; return; }
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) { setLoadError(body.error ?? 'No se pudo cargar el tablero.'); return; }
        setData(body);
        setLoadError('');
      })
      .catch(() => { if (!cancelled) setLoadError('No se pudo cargar el tablero. Probá de nuevo en un rato.'); });
    return () => { cancelled = true; };
  }, [range]);

  // Entra al proyecto (misma cookie que /admin/proyectos) y va a la pantalla pedida.
  const openProject = async (projectId: string, href: string, key: string) => {
    setOpening(key);
    try {
      const res = await fetch('/api/admin/active-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId }),
      });
      if (!res.ok) throw new Error(String(res.status));
      window.location.assign(href); // recarga: las rutas API leen la cookie nueva
    } catch {
      setOpening(null);
      toast('No se pudo entrar a ese proyecto.', 'error');
    }
  };

  const t = data?.totals;
  const funnelMax = data ? Math.max(1, ...LEAD_STAGES.map((s) => data.funnel[s])) : 1;

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F5F3EE]">
      <main className="max-w-[1100px] mx-auto px-4 py-8 sm:px-10 sm:py-10 flex flex-col gap-6">
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div className="flex flex-col gap-1">
            <h1 className="m-0 text-[36px] sm:text-[44px] leading-none font-semibold text-gray-900">Tablero</h1>
            {data && <p className="m-0 text-sm text-gray-600">{data.company.name} · {data.company.projectCount} de {data.company.maxProjects} proyectos del cupo</p>}
          </div>
          <div role="tablist" aria-label="Período" className="flex gap-1 rounded-[12px] border border-gray-200 bg-white p-1">
            {RANGES.map((r) => (
              <button
                key={r.id} type="button" role="tab" aria-selected={range === r.id}
                onClick={() => setRange(r.id)}
                className={`min-h-[36px] px-3 rounded-[9px] text-sm font-semibold ${range === r.id ? 'bg-brand-700 text-white' : 'text-gray-700 hover:bg-gray-50'}`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && t && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Stat label="Consultas" value={fmtInt(t.leads)} hint={`${fmtPct(t.conversion)} de los visitantes`} />
              <Stat label="Sin contactar" value={fmtInt(t.uncontacted)} hint="esperando respuesta" accent={t.uncontacted > 0} />
              <Stat label="Visitas próximas" value={fmtInt(t.upcomingVisits)} hint={`${fmtInt(t.visitsDone)} realizadas en el período`} />
              <Stat label="Visitantes del sitio" value={fmtInt(t.visitors)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Stat
                label="Unidades vendidas"
                value={`${fmtInt(t.units.sold)} / ${fmtInt(t.units.total)}`}
                hint={`${fmtInt(t.units.reserved)} reservadas · ${fmtInt(t.units.available)} disponibles`}
              />
              <Stat
                label="Monto vendido"
                value={t.soldValue.length ? t.soldValue.map((v) => fmtMoney(v.currency, v.amount)).join(' + ') : '—'}
                hint="suma de los precios de las unidades vendidas"
              />
            </div>

            <section className={CARD} aria-label="Consultas por etapa">
              <h2 className={SECTION_TITLE}>Consultas por etapa</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {LEAD_STAGES.map((s) => (
                  <div key={s} className="flex flex-col gap-1.5">
                    <span className="text-sm text-gray-600">{LEAD_STAGE_LABELS[s]}</span>
                    <span className="text-xl font-semibold text-gray-900 tabular-nums">{fmtInt(data.funnel[s])}</span>
                    <span className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                      <span className="block h-full rounded-full bg-brand-700" style={{ width: `${(data.funnel[s] / funnelMax) * 100}%` }} />
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className={CARD} aria-label="Para atender">
                <h2 className={SECTION_TITLE}>Para atender</h2>
                {data.attention.length === 0 && <p className="m-0 text-sm text-gray-600">No hay consultas sin contactar.</p>}
                <ul className="m-0 p-0 list-none flex flex-col divide-y divide-gray-100">
                  {data.attention.map((l) => (
                    <li key={l.id}>
                      <button
                        type="button" disabled={opening !== null}
                        onClick={() => openProject(l.projectId, `/admin/leads?tab=tablero&lead=${l.id}`, `lead-${l.id}`)}
                        className={ROW_BTN}
                      >
                        <span className="min-w-0 flex flex-col">
                          <span className="text-sm font-medium text-gray-900 truncate">{l.name || 'Sin nombre'}</span>
                          <span className="text-xs text-gray-600 truncate">
                            {l.projectName}{l.unitName ? ` · ${l.unitName}` : ''}{l.source ? ` · ${SOURCE_LABELS[l.source] ?? l.source}` : ''}
                          </span>
                        </span>
                        <span className="text-xs text-gray-500 whitespace-nowrap">{opening === `lead-${l.id}` ? 'Abriendo…' : formatRelativeTime(l.createdAt)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>

              <section className={CARD} aria-label="Próximas visitas">
                <h2 className={SECTION_TITLE}>Próximas visitas</h2>
                {data.upcoming.length === 0 && <p className="m-0 text-sm text-gray-600">No hay visitas agendadas.</p>}
                <ul className="m-0 p-0 list-none flex flex-col divide-y divide-gray-100">
                  {data.upcoming.map((v) => (
                    <li key={v.id}>
                      <button
                        type="button" disabled={opening !== null}
                        onClick={() => openProject(v.projectId, '/admin/leads?tab=visitas', `visita-${v.id}`)}
                        className={ROW_BTN}
                      >
                        <span className="min-w-0 flex flex-col">
                          <span className="text-sm font-medium text-gray-900 truncate">{fmtVisit(v.start)}</span>
                          <span className="text-xs text-gray-600 truncate">{v.projectName}{v.name ? ` · ${v.name}` : ''}</span>
                        </span>
                        <span className={`text-xs font-semibold whitespace-nowrap ${v.status === 'confirmada' ? 'text-emerald-700' : 'text-gray-500'}`}>
                          {opening === `visita-${v.id}` ? 'Abriendo…' : v.status === 'confirmada' ? 'Confirmada' : 'Agendada'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <section className={CARD} aria-label="Por proyecto">
              <h2 className={SECTION_TITLE}>Por proyecto</h2>
              {data.projects.length === 0 && <p className="m-0 text-sm text-gray-600">Todavía no hay proyectos.</p>}
              {data.projects.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left text-gray-900">
                    <thead>
                      <tr className="text-gray-600">
                        <th className="py-2 pr-3 font-semibold">Proyecto</th>
                        <th className="py-2 pr-3 font-semibold text-right">Consultas</th>
                        <th className="py-2 pr-3 font-semibold text-right">Sin contactar</th>
                        <th className="py-2 pr-3 font-semibold text-right">Visitas próximas</th>
                        <th className="py-2 pr-3 font-semibold text-right">Visitantes</th>
                        <th className="py-2 pr-3 font-semibold text-right">Vendidas</th>
                        <th className="py-2 font-semibold">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.projects.map((p) => (
                        <tr key={p.id} className="border-t border-gray-200">
                          <td className="py-2 pr-3">
                            <button
                              type="button" disabled={opening !== null}
                              onClick={() => openProject(p.id, '/admin', `proyecto-${p.id}`)}
                              className="font-semibold text-brand-700 hover:underline text-left disabled:opacity-60"
                            >
                              {opening === `proyecto-${p.id}` ? 'Abriendo…' : p.name}
                            </button>
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">{fmtInt(p.leads)}</td>
                          <td className={`py-2 pr-3 text-right tabular-nums ${p.uncontacted > 0 ? 'font-semibold text-amber-800' : ''}`}>{fmtInt(p.uncontacted)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{fmtInt(p.upcomingVisits)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{fmtInt(p.visitors)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{p.unitsTotal ? `${fmtInt(p.unitsSold)} / ${fmtInt(p.unitsTotal)}` : '—'}</td>
                          <td className="py-2">
                            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${p.published ? 'bg-emerald-100 text-emerald-900' : 'bg-gray-100 text-gray-700'}`}>
                              {p.published ? 'Publicado' : 'Borrador'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="m-0 text-xs text-gray-500">Consultas y visitantes del período elegido. Sin contactar, visitas próximas y vendidas: al día de hoy.</p>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

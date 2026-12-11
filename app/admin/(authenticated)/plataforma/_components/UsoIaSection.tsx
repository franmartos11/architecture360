'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { aiUsageRows, currentMonth, type AiUsageCompany, type AiUsageSummary } from '@/lib/platform-ai-usage';
import { Card, ProgressBar, screenLeadClass, StatStrip, fieldClass } from '@/components/admin/panel-ui';
import ResponsiveTable from '@/components/admin/ResponsiveTable';
import { getJson, usePlatformData } from '../_lib/use-platform-data';
import { SECTION_TITLE, fmtUsd, plural } from '../_lib/format';

const ORIGIN_LABELS: Record<string, string> = { respuesta: 'Respuesta', seguimiento: 'Seguimiento', web: 'Web', simulador: 'Simulador' };

type Row = AiUsageCompany & { share: number };

// Los últimos 6 meses (hora Argentina), del actual hacia atrás.
function lastMonths(count: number): { value: string; label: string }[] {
  const [y, m] = currentMonth(new Date()).split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 15));
    const name = d.toLocaleDateString('es-AR', { month: 'long', timeZone: 'UTC' });
    return { value: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, label: `${name} ${d.getUTCFullYear()}` };
  });
}

const pct = (share: number) => `${Math.round(share * 100)} %`;

// Uso de IA de todas las empresas en un mes: gasto, respuestas y reparto por empresa.
export default function UsoIaSection() {
  const { companies } = usePlatformData({ empresas: true });
  const months = useMemo(() => lastMonths(6), []);
  const [month, setMonth] = useState(months[0].value);
  const [data, setData] = useState<AiUsageSummary | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getJson<AiUsageSummary>(`/api/admin/plataforma/uso-ia?month=${month}`)
      .then((d) => { if (alive) setData(d); })
      .catch(() => { if (alive) setError('No se pudo cargar el uso de IA.'); });
    return () => { alive = false; };
  }, [month]);

  const usage = useMemo(() => (data ? aiUsageRows(data, companies ?? []) : null), [data, companies]);
  // Costo promedio sobre las respuestas con precio: las que no lo tienen no suman costo.
  const priced = data ? data.responses - data.unpriced : 0;
  const total = companies ? companies.length : null;

  const detail = (c: Row) => (
    <div className="grid sm:grid-cols-2 gap-4 pt-1">
      <div>
        <h3 className={SECTION_TITLE}>Por proyecto</h3>
        <ul className="m-0 mt-1.5 p-0 list-none flex flex-col gap-1 text-sm text-gray-900">
          {c.projects.map((p) => (
            <li key={p.id} className="flex justify-between gap-2">
              <span className="min-w-0 break-words">{p.name}</span>
              <span className="text-gray-600 whitespace-nowrap">{fmtUsd(p.usd)} · {p.responses}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className={SECTION_TITLE}>Por origen</h3>
        <ul className="m-0 mt-1.5 p-0 list-none flex flex-col gap-1 text-sm text-gray-900">
          {Object.entries(c.byOrigin).map(([o, n]) => (
            <li key={o} className="flex justify-between gap-2">
              <span>{ORIGIN_LABELS[o] ?? o}</span>
              <span className="text-gray-600">{n}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );

  const nameButton = (c: Row) => (
    <button
      type="button" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}
      className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 text-left text-sm font-medium text-gray-900 hover:underline"
    >
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-gray-500 transition-transform ${open === c.id ? 'rotate-90' : ''}`}><path d="M9 6l6 6-6 6" /></svg>
      {c.name}
    </button>
  );
  const share = (c: Row) => (
    <span className="flex items-center gap-3 min-w-[140px]">
      <span className="flex-1"><ProgressBar value={c.share} max={1} /></span>
      <span className="text-xs text-gray-600 w-12 text-right whitespace-nowrap">{pct(c.share)}</span>
    </span>
  );

  const others = usage?.others.count ?? 0;
  const othersLabel = others === 1 ? 'La otra empresa sin uso' : `Las otras ${others} empresas sin uso`;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-x-6 gap-y-3 flex-wrap">
        <div className="min-w-0 flex flex-col gap-1">
          <h1 className="sr-only">Uso de IA</h1>
          <p className={screenLeadClass}>Gasto de IA de todas las empresas</p>
        </div>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium text-gray-700 max-sm:w-full">
          Mes
          <select
            value={month}
            onChange={(e) => { setMonth(e.target.value); setData(null); setError(''); setOpen(null); }}
            className={`${fieldClass} sm:!w-auto`}
          >
            {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
      </div>

      {error && <p role="alert" className="m-0 text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

      {data && usage && (
        <>
          <StatStrip
            stats={[
              { label: 'Gasto del mes', value: fmtUsd(data.totalUsd) },
              { label: 'Respuestas', value: data.responses },
              { label: 'Costo por respuesta', value: priced > 0 ? fmtUsd(data.totalUsd / priced) : '—', hint: 'promedio' },
              { label: 'Empresas que la usan', value: total === null ? data.companies.length : `${data.companies.length} de ${total}` },
            ]}
          />
          {data.unpriced > 0 && (
            <p role="status" className="m-0 rounded-[12px] border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              {data.unpriced} {data.unpriced === 1 ? 'respuesta con un modelo sin precio cargado: no suma' : 'respuestas con un modelo sin precio cargado: no suman'} costo.
            </p>
          )}
          <Card padded={false} className="overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100">
              <h2 className="m-0 text-[15px] font-semibold text-gray-900">Por empresa</h2>
            </div>
            {data.companies.length === 0 ? (
              <p className="m-0 p-4 text-sm text-gray-600">No hubo respuestas de IA en este mes.</p>
            ) : (
              <div className="max-sm:p-3">
                <ResponsiveTable<Row>
                  rows={usage.rows}
                  rowKey={(c) => c.id}
                  expanded={(c) => (open === c.id ? detail(c) : null)}
                  columns={[
                    { key: 'empresa', header: 'Empresa', cell: nameButton },
                    { key: 'parte', header: 'Parte del gasto', cell: share },
                    { key: 'respuestas', header: 'Respuestas', cell: (c) => c.responses, className: 'tabular-nums' },
                    { key: 'gasto', header: 'Gasto', cell: (c) => <span className="whitespace-nowrap font-medium">{fmtUsd(c.usd)}</span>, className: 'tabular-nums' },
                  ]}
                  card={(c) => (
                    <div className="rounded-xl border border-gray-200 bg-white p-3.5 flex flex-col gap-2.5">
                      {nameButton(c)}
                      {share(c)}
                      <p className="m-0 text-sm text-gray-600">{plural(c.responses, 'respuesta', 'respuestas')} · <span className="font-medium text-gray-900">{fmtUsd(c.usd)}</span></p>
                      {open === c.id && detail(c)}
                    </div>
                  )}
                />
                {others > 0 && (
                  <p className="m-0 px-4 py-3 text-sm text-gray-600 max-sm:px-1 sm:border-t sm:border-gray-100">
                    {othersLabel} · {plural(0, 'respuesta', 'respuestas')} · {fmtUsd(0)}.{' '}
                    <Link href="/admin/plataforma/empresas" className="font-semibold text-brand-700 hover:underline">Ver empresas</Link>
                  </p>
                )}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

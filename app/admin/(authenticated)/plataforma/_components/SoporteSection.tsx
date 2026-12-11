'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { supportDurationMinutes } from '@/lib/platform-people';
import { Badge, Card, CardHeader, screenLeadClass, btnPrimary, fieldClass } from '@/components/admin/panel-ui';
import ResponsiveTable from '@/components/admin/ResponsiveTable';
import { usePlatformData } from '../_lib/use-platform-data';
import { usePlatformActions } from '../_lib/use-platform-actions';
import type { SupportLogRow } from '../_lib/types';
import { fmtDateTime, fmtTime, supportOutcome } from '../_lib/format';

const fmtDuration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);

// Soporte: entrar a una empresa desde adentro de su panel y el registro de las sesiones.
export default function SoporteSection() {
  const { companies, support, loadError, ready, reload } = usePlatformData({ empresas: true, soporte: true });
  const { busy, enterSupport, leaveSupport } = usePlatformActions(reload);
  const [companyId, setCompanyId] = useState('');
  const [reason, setReason] = useState('');
  const now = useMemo(() => new Date(), []);

  const sorted = useMemo(() => (companies ?? []).slice().sort((a, b) => a.name.localeCompare(b.name, 'es')), [companies]);
  const target = sorted.find((c) => c.id === companyId);
  const activeId = support?.active?.id ?? null;

  const company = (r: SupportLogRow) =>
    r.companyName ? (
      <Link href={`/admin/plataforma/empresas/${r.companyId}`} className="text-sm font-medium text-gray-900 hover:underline">{r.companyName}</Link>
    ) : (
      <span className="text-sm text-gray-600">Empresa borrada</span>
    );
  const duration = (r: SupportLogRow) => {
    const live = r.id === activeId;
    return (
      <span className="flex items-center gap-2 flex-wrap">
        <span>{fmtDuration(supportDurationMinutes(r.startedAt, r.expiresAt, r.endedAt, now))}</span>
        <span className="text-xs text-gray-600">{live ? <Badge tone="warn" dot>{supportOutcome(r, activeId)}</Badge> : supportOutcome(r, activeId)}</span>
      </span>
    );
  };
  const reasonText = (r: SupportLogRow) => (r.reason ? <span className="break-words">{r.reason}</span> : <span className="text-gray-500">—</span>);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="sr-only">Soporte</h1>
        <p className={screenLeadClass}>Ayudá a una empresa desde adentro de su panel</p>
      </div>

      {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
      {!ready && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}
      {ready && !support && <p className="m-0 text-sm text-gray-600">El modo soporte todavía no está disponible.</p>}

      {support?.active && (
        <div role="status" className="rounded-[12px] border border-amber-300 bg-amber-50 px-4 py-3 flex items-center gap-3 flex-wrap text-sm text-amber-950">
          <span>
            Estás en modo soporte en <strong className="font-semibold">{support.active.companyName}</strong> hasta las {fmtTime(support.active.expiresAt)}.
          </span>
          <a href="/admin/tablero" className="ml-auto min-h-[44px] inline-flex items-center px-2 text-sm font-semibold text-brand-700 hover:underline">Ir a su tablero</a>
          <button type="button" disabled={busy} onClick={leaveSupport} className="min-h-[44px] px-2 text-sm font-semibold text-red-700 hover:underline disabled:opacity-60">Salir</button>
        </div>
      )}

      {support && companies && (
        <Card>
          <form
            aria-label="Nueva sesión de soporte" className="flex flex-col gap-4"
            onSubmit={(e) => { e.preventDefault(); if (target) void enterSupport(target, '/admin/tablero', reason); }}
          >
            <div className="flex flex-col gap-1">
              <h2 className="m-0 text-[15px] font-semibold text-gray-900">Nueva sesión de soporte</h2>
              <p className="m-0 text-[13px] text-gray-600">Ves el panel como lo ve la empresa. Dura 2 horas y queda registrada.</p>
            </div>
            <div className="flex gap-3 flex-wrap items-end">
              <label className="flex flex-col gap-1.5 text-[13px] font-medium text-gray-700 flex-[1_1_240px] min-w-0">
                Empresa
                <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} required className={fieldClass}>
                  <option value="" disabled>Elegí una empresa</option>
                  {sorted.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-medium text-gray-700 flex-[2_1_320px] min-w-0">
                Motivo
                <input
                  value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200}
                  placeholder="Ej.: ayuda para publicar su primer proyecto" className={fieldClass}
                />
              </label>
              <button type="submit" disabled={busy || !target} className={`${btnPrimary} max-sm:w-full`}>Entrar como soporte</button>
            </div>
          </form>
        </Card>
      )}

      {support && (
        <Card padded={false} className="overflow-hidden">
          <div className="p-4 sm:px-5 border-b border-gray-100"><CardHeader title="Registro de soporte" /></div>
          <div className="max-sm:p-3">
          <ResponsiveTable<SupportLogRow>
            rows={support.log}
            rowKey={(r) => r.id}
            empty={(
              <div className="px-5 py-10 flex flex-col items-center gap-1 text-center">
                <span className="text-sm font-medium text-gray-900">Todavía no entraste a ninguna empresa</span>
                <span className="text-[13px] text-gray-600">Cada sesión aparece acá con su motivo.</span>
              </div>
            )}
            columns={[
              { key: 'inicio', header: 'Inicio', cell: (r) => <span className="whitespace-nowrap text-gray-600">{fmtDateTime(r.startedAt)}</span> },
              { key: 'empresa', header: 'Empresa', cell: company },
              { key: 'motivo', header: 'Motivo', cell: reasonText },
              { key: 'duracion', header: 'Duración', cell: duration },
            ]}
            card={(r) => (
              <div className="rounded-xl border border-gray-200 bg-white p-3.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {company(r)}
                  <span className="text-xs text-gray-600">{fmtDateTime(r.startedAt)}</span>
                </div>
                <p className="m-0 text-sm text-gray-900">{reasonText(r)}</p>
                <div className="text-sm text-gray-900">{duration(r)}</div>
              </div>
            )}
          />
          </div>
        </Card>
      )}
    </div>
  );
}

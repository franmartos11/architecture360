'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams, useSelectedLayoutSegment } from 'next/navigation';
import { buildCompanyRows, companyEstado, countByEstado, filterCompanies, parseEstado, parseSenal, type Estado } from '@/lib/platform-companies';
import { Badge, Card, screenLeadClass, btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import SegmentedTabs from '@/components/admin/SegmentedTabs';
import { usePlatformData, useLastSignIns, type PlatformInitial } from '../_lib/use-platform-data';
import { usePlatformActions } from '../_lib/use-platform-actions';
import { SIGNAL_TONE, daysLabel, fmtTime, motivosText, signalLabel, trialLabel } from '../_lib/format';
import { EmpresasProvider } from './EmpresasContext';

const DOT: Record<string, string> = { approved: 'bg-brand-700', pending: 'bg-amber-600', blocked: 'bg-red-600', trial: 'bg-sky-600' };
const BASE = '/admin/plataforma/empresas';

// Lista (izquierda) y detalle (children, derecha). Debajo de lg se ve uno u otro según haya empresa abierta.
// `renderedAt`: cuándo armó el servidor el layout (Date.now()).
export default function EmpresasShell({ children, initial, renderedAt }: { children: React.ReactNode; initial?: PlatformInitial; renderedAt?: number }) {
  const data = usePlatformData({ empresas: true, personas: true, conflictos: true, soporte: true, ia: true }, initial, renderedAt);
  const { companies, conflicts, support, loadError, ready, reload } = data;
  const actions = usePlatformActions(reload);
  const { busy, send, leaveSupport } = actions;
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const openId = useSelectedLayoutSegment();
  const hasId = openId !== null;

  const daysSinceLogin = useLastSignIns(data.people, data.now);
  const rows = useMemo(() => buildCompanyRows(companies ?? [], daysSinceLogin), [companies, daysSinceLogin]);

  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newQuota, setNewQuota] = useState('1');
  const [newTrial, setNewTrial] = useState(false);

  const counts = useMemo(() => countByEstado(rows), [rows]);
  const openRow = rows.find((r) => r.id === openId);
  const estado: Estado = parseEstado(search.get('estado')) ?? (openRow ? companyEstado(openRow.status) : counts.pendientes > 0 ? 'pendientes' : 'activas');
  const senal = parseSenal(search.get('senal'));
  const visible = useMemo(() => filterCompanies(rows, { estado, senal, q }), [rows, estado, senal, q]);

  const setParam = (key: string, value: string | null) => {
    const p = new URLSearchParams(search.toString());
    if (value) p.set(key, value); else p.delete(key);
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };
  const qs = search.toString();
  const rowHref = (id: string) => `${BASE}/${id}${qs ? `?${qs}` : ''}`;

  // Baja hasta #conflictos cuando llegan los datos.
  useEffect(() => {
    if (!ready || window.location.hash !== '#conflictos') return;
    const t = window.setTimeout(() => document.getElementById('conflictos')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    return () => window.clearTimeout(t);
  }, [ready]);

  const createCompany = async () => {
    const quota = Number(newQuota);
    if (!newName.trim() || newQuota.trim() === '' || !Number.isInteger(quota) || quota < 0) return;
    const created = await send('/api/admin/plataforma/empresas', 'POST', { name: newName, maxProjects: quota, ...(newTrial ? { trial: true } : {}) }, 'Empresa creada. Ahora sumale gente.', 'No se pudo crear la empresa.');
    if (created) {
      setCreating(false);
      setNewName('');
      setNewQuota('1');
      setNewTrial(false);
      const id = created.id;
      if (typeof id === 'string') router.push(`${BASE}/${id}`);
    }
  };

  const ctx = { ...data, ...actions, rows };

  return (
    <EmpresasProvider value={ctx}>
      <div className="flex flex-col gap-5">
        <div className={`${hasId ? 'max-xl:hidden ' : ''}flex items-center justify-between gap-x-6 gap-y-3 flex-wrap`}>
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="sr-only">Empresas</h1>
            {companies && <p className={screenLeadClass}>{counts.activas} {counts.activas === 1 ? 'activa' : 'activas'}</p>}
          </div>
          <button type="button" onClick={() => setCreating(true)} className={`${btnPrimary} max-sm:w-full`}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
            Nueva empresa
          </button>
        </div>

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!ready && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {support?.active && (
          <div role="status" className="rounded-[12px] border border-amber-300 bg-amber-50 px-4 py-3 flex items-center gap-3 flex-wrap text-sm text-amber-950">
            <span>
              Estás en modo soporte en <strong className="font-semibold">{support.active.companyName}</strong> hasta las {fmtTime(support.active.expiresAt)}.
            </span>
            <a href="/admin/tablero" className="ml-auto min-h-[44px] inline-flex items-center px-2 text-sm font-semibold text-brand-700 hover:underline">Ir a su tablero</a>
            <button type="button" disabled={busy} onClick={leaveSupport} className="min-h-[44px] px-2 text-sm font-semibold text-red-700 hover:underline disabled:opacity-60">Salir</button>
          </div>
        )}

        {creating && (
          <Card>
            <form aria-label="Nueva empresa" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void createCompany(); }}>
              <h2 className="m-0 text-lg font-semibold text-gray-900">Nueva empresa</h2>
              <p className="m-0 text-sm text-gray-600">{newTrial ? 'Queda en prueba 30 días con un proyecto.' : 'Queda aprobada al instante.'} Después le sumás la gente por mail.</p>
              <div className="flex gap-3 flex-wrap items-end">
                <label className="flex flex-col gap-1 text-sm text-gray-900 flex-1 min-w-[220px]">
                  Nombre
                  <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={120} required autoFocus className={fieldClass} />
                </label>
                <label className="flex flex-col gap-1 text-sm text-gray-900">
                  Cupo de proyectos
                  <input type="number" min={0} step={1} inputMode="numeric" value={newQuota} onChange={(e) => setNewQuota(e.target.value)} required disabled={newTrial} className={`${fieldClass} sm:w-32`} />
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-900 min-h-[44px]">
                  <input type="checkbox" checked={newTrial} onChange={(e) => setNewTrial(e.target.checked)} />
                  En prueba
                </label>
                <button type="submit" disabled={busy || !newName.trim()} className={btnPrimary}>Crear</button>
                <button type="button" onClick={() => setCreating(false)} className={btnSecondary}>Cancelar</button>
              </div>
            </form>
          </Card>
        )}

        {ready && (
          <div className="grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)] items-start">
            <section aria-label="Lista de empresas" className={`${hasId ? 'max-xl:hidden ' : ''}min-w-0`}>
              <Card padded={false} className="overflow-hidden">
                <div className="p-3 flex flex-col gap-2.5 border-b border-gray-100">
                  <SegmentedTabs<Estado>
                    label="Estado"
                    value={estado}
                    onChange={(v) => setParam('estado', v)}
                    options={[
                      { value: 'activas', label: `Activas ${counts.activas}` },
                      { value: 'pendientes', label: `Pendientes ${counts.pendientes}` },
                      { value: 'prueba', label: `En prueba ${counts.prueba}` },
                      { value: 'bloqueadas', label: `Bloqueadas ${counts.bloqueadas}` },
                    ]}
                  />
                  <input
                    type="search" value={q} onChange={(e) => setQ(e.target.value)}
                    placeholder="Buscar por nombre" aria-label="Buscar empresa por nombre" className={fieldClass}
                  />
                  {senal && (
                    <div className="flex items-center gap-2 flex-wrap text-sm text-gray-700">
                      Filtro:
                      <Badge tone={SIGNAL_TONE[senal]}>{signalLabel(senal, 0).replace(/^0 /, '')}</Badge>
                      <button type="button" onClick={() => setParam('senal', null)} className="min-h-[44px] px-1 text-sm font-semibold text-brand-700 hover:underline">Quitar</button>
                    </div>
                  )}
                </div>
                {visible.length === 0 ? (
                  <p className="m-0 p-4 text-sm text-gray-600">No hay empresas para mostrar.</p>
                ) : (
                  <ul className="m-0 p-0 list-none flex flex-col">
                    {visible.map((r) => {
                      const current = r.id === openId;
                      const trial = r.status === 'trial';
                      const seen = trial ? null : r.days === null ? (daysSinceLogin ? 'nunca ingresó' : null) : r.days >= 30 ? `${r.days} d sin entrar` : daysLabel(r.days);
                      return (
                        <li key={r.id} className="border-t border-gray-100 first:border-t-0">
                          <a
                            href={rowHref(r.id)}
                            onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); router.push(rowHref(r.id)); } }}
                            aria-current={current ? 'page' : undefined}
                            className={`flex items-center gap-3 px-4 py-3 min-h-[56px] hover:bg-gray-50 ${current ? 'bg-gray-100' : ''}`}
                          >
                            <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${DOT[r.status] ?? 'bg-gray-400'}`} />
                            <span className="min-w-0 flex flex-col">
                              <span className={`text-sm text-gray-900 truncate ${current ? 'font-semibold' : 'font-medium'}`}>{r.name}</span>
                              <span className="text-xs text-gray-600 truncate">
                                {r.company.projectCount} / {r.company.maxProjects} proyectos{seen ? ` · ${seen}` : ''}
                              </span>
                              {trial && (
                                <span className="text-xs text-gray-600 truncate">
                                  {trialLabel(r.company.trialEndsAt, data.now)}{r.company.verifiedPhone ? ` · ${r.company.verifiedPhone}` : ''}
                                </span>
                              )}
                              {trial && r.company.posibleRepetida.length > 0 && (
                                <span className="text-xs font-medium text-amber-800 truncate">Posible repetida · {motivosText(r.company.posibleRepetida)}</span>
                              )}
                            </span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            </section>

            <div className={`${hasId ? '' : 'max-xl:hidden '}min-w-0`}>{children}</div>
          </div>
        )}

        {ready && conflicts.length > 0 && (
          <section id="conflictos" aria-label="Conflictos" className={`${hasId ? 'max-xl:hidden ' : ''}scroll-mt-20`}>
            <Card>
              <h2 className="m-0 text-lg font-semibold text-gray-900">Conflictos de la migración</h2>
              <p className="m-0 mt-1 mb-3 text-sm text-gray-600">Roles por proyecto que la migración no pudo pasar a la empresa.</p>
              <ul className="m-0 p-0 list-none flex flex-col gap-2.5">
                {conflicts.map((k) => (
                  <li key={`${k.userId}-${k.projectId}`} className="text-sm text-gray-900">
                    <strong className="font-semibold">{k.email ?? k.userId}</strong>
                    {' · '}proyecto {k.projectName ?? k.projectId ?? '—'}
                    {' · '}empresa {k.companyName ?? '—'}
                    {k.previousRole && <span className="text-gray-600"> · rol anterior: {k.previousRole}</span>}
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        )}
      </div>
    </EmpresasProvider>
  );
}

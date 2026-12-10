'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { openProject } from '@/lib/open-project';
import { LEAD_STAGES, LEAD_STAGE_LABELS, type LeadStage } from '@/lib/company-dashboard';

// Consultas de todos los proyectos de la empresa (administradores y gestores).
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md

interface CompanyLead {
  id: string;
  projectId: string;
  projectName: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  unitName: string | null;
  source: string | null;
  status: string;
  createdAt: string;
}

interface ConsultasData {
  leads: CompanyLead[];
  counts: Record<'all' | LeadStage, number>;
  truncated: boolean;
  projects: { id: string; name: string }[];
}

const SOURCE_LABELS: Record<string, string> = { whatsapp_bot: 'WhatsApp', chat_web: 'Chat del sitio', sitio: 'Sitio', web: 'Sitio' };
const FORBIDDEN = 'Esto es para administradores y gestores de la empresa.';
const CARD = 'rounded-[14px] border border-gray-200 bg-white';
const CONTROL = 'min-h-[44px] rounded-[10px] border border-gray-300 bg-white px-3 text-sm text-gray-900';

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });

function StageSelect({ lead, disabled, onChange }: { lead: CompanyLead; disabled: boolean; onChange: (status: string) => void }) {
  const known = (LEAD_STAGES as readonly string[]).includes(lead.status);
  return (
    <select
      aria-label={`Etapa de ${lead.name || 'la consulta'}`}
      value={lead.status} disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={`${CONTROL} w-full sm:w-auto disabled:opacity-60`}
    >
      {!known && <option value={lead.status}>{lead.status}</option>}
      {LEAD_STAGES.map((s) => <option key={s} value={s}>{LEAD_STAGE_LABELS[s]}</option>)}
    </select>
  );
}

function Contact({ lead }: { lead: CompanyLead }) {
  if (!lead.phone && !lead.email) return <span className="text-gray-500">—</span>;
  return (
    <span className="flex flex-col gap-0.5 min-w-0">
      {lead.phone && <a href={`tel:${lead.phone}`} className="text-brand-700 hover:underline">{lead.phone}</a>}
      {lead.email && <a href={`mailto:${lead.email}`} className="text-brand-700 hover:underline break-all">{lead.email}</a>}
    </span>
  );
}

export default function ConsultasPage() {
  const toast = useToast();
  const [stage, setStage] = useState<'all' | LeadStage>('all');
  const [project, setProject] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState(''); // el buscador, ya con la espera de 300 ms
  const [data, setData] = useState<ConsultasData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loadedKey, setLoadedKey] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const params = new URLSearchParams();
  if (project) params.set('project', project);
  if (stage !== 'all') params.set('status', stage);
  if (q) params.set('q', q);
  const key = `${params}#${reload}`;
  const loading = loadedKey !== key;

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/empresa/consultas?${params}`)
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
      .finally(() => { if (!cancelled) setLoadedKey(key); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const changeStatus = async (lead: CompanyLead, status: string) => {
    if (status === lead.status) return;
    setSaving(lead.id);
    try {
      const res = await fetch(`/api/admin/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(String(res.status));
      // Se actualiza la fila y se vuelve a pedir: los conteos de las pestañas cambian.
      setData((d) => d && { ...d, leads: d.leads.map((l) => (l.id === lead.id ? { ...l, status } : l)) });
      setReload((n) => n + 1);
    } catch {
      toast('No se pudo cambiar la etapa.', 'error');
    } finally {
      setSaving(null);
    }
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

  const OpenButton = ({ lead }: { lead: CompanyLead }) => (
    <button
      type="button" disabled={opening !== null} onClick={() => open(lead)}
      className="min-h-[44px] px-4 rounded-[10px] border border-gray-300 bg-white text-sm font-semibold text-brand-700 hover:bg-gray-50 disabled:opacity-60"
    >
      {opening === lead.id ? 'Abriendo…' : 'Abrir'}
    </button>
  );

  const tabs: { id: 'all' | LeadStage; label: string }[] = [{ id: 'all', label: 'Todas' }, ...LEAD_STAGES.map((s) => ({ id: s, label: LEAD_STAGE_LABELS[s] }))];
  const leads = data?.leads ?? [];

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F5F3EE]">
      <main className="max-w-[1100px] mx-auto px-4 py-8 sm:px-10 sm:py-10 flex flex-col gap-6">
        <h1 className="m-0 text-[36px] sm:text-[44px] leading-none font-semibold text-gray-900">Consultas</h1>

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && (
          <>
            <div className="flex flex-col gap-3">
              <div role="tablist" aria-label="Etapa" className="flex gap-1 overflow-x-auto rounded-[12px] border border-gray-200 bg-white p-1 self-start max-w-full">
                {tabs.map((t) => (
                  <button
                    key={t.id} type="button" role="tab" aria-selected={stage === t.id}
                    onClick={() => setStage(t.id)}
                    className={`min-h-[44px] px-3 rounded-[9px] text-sm font-semibold whitespace-nowrap ${stage === t.id ? 'bg-brand-700 text-white' : 'text-gray-700 hover:bg-gray-50'}`}
                  >
                    {t.label} <span className="tabular-nums opacity-80">{data.counts[t.id].toLocaleString('es-AR')}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <select aria-label="Proyecto" value={project} onChange={(e) => setProject(e.target.value)} className={CONTROL}>
                  <option value="">Todos los proyectos</option>
                  {(data.projects).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <input
                  type="search" aria-label="Buscar" placeholder="Buscar por nombre, mail o teléfono"
                  value={search} onChange={(e) => setSearch(e.target.value)}
                  className={`${CONTROL} flex-1 min-w-0`}
                />
              </div>
            </div>

            {data.truncated && (
              <p className="m-0 rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Mostrando las 300 más nuevas. Usá los filtros para ver otras.
              </p>
            )}

            <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
              {leads.length === 0 && <p className={`${CARD} m-0 p-5 text-sm text-gray-600`}>No hay consultas para estos filtros.</p>}

              {leads.length > 0 && (
                <>
                  {/* Pantallas anchas: tabla */}
                  <div className={`${CARD} hidden md:block overflow-x-auto`}>
                    <table className="w-full text-sm text-left text-gray-900">
                      <thead>
                        <tr className="text-gray-600">
                          <th className="py-3 pl-4 pr-3 font-semibold">Fecha</th>
                          <th className="py-3 pr-3 font-semibold">Nombre</th>
                          <th className="py-3 pr-3 font-semibold">Contacto</th>
                          <th className="py-3 pr-3 font-semibold">Proyecto</th>
                          <th className="py-3 pr-3 font-semibold">Unidad</th>
                          <th className="py-3 pr-3 font-semibold">Origen</th>
                          <th className="py-3 pr-3 font-semibold">Etapa</th>
                          <th className="py-3 pr-4"><span className="sr-only">Abrir</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {leads.map((l) => (
                          <tr key={l.id} className="border-t border-gray-200 align-top">
                            <td className="py-3 pl-4 pr-3 whitespace-nowrap">{fmtDate(l.createdAt)}</td>
                            <td className="py-3 pr-3 font-medium">{l.name || 'Sin nombre'}</td>
                            <td className="py-3 pr-3"><Contact lead={l} /></td>
                            <td className="py-3 pr-3">{l.projectName}</td>
                            <td className="py-3 pr-3">{l.unitName || '—'}</td>
                            <td className="py-3 pr-3">{l.source ? (SOURCE_LABELS[l.source] ?? l.source) : '—'}</td>
                            <td className="py-3 pr-3"><StageSelect lead={l} disabled={saving === l.id} onChange={(s) => changeStatus(l, s)} /></td>
                            <td className="py-3 pr-4 text-right"><OpenButton lead={l} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Celular: tarjetas */}
                  <ul className="m-0 p-0 list-none flex flex-col gap-3 md:hidden">
                    {leads.map((l) => (
                      <li key={l.id} className={`${CARD} p-4 flex flex-col gap-3`}>
                        <div className="flex items-start justify-between gap-3">
                          <span className="font-semibold text-gray-900">{l.name || 'Sin nombre'}</span>
                          <span className="text-xs text-gray-500 whitespace-nowrap">{fmtDate(l.createdAt)}</span>
                        </div>
                        <div className="text-sm"><Contact lead={l} /></div>
                        <p className="m-0 text-sm text-gray-600">
                          {l.projectName}{l.unitName ? ` · ${l.unitName}` : ''}{l.source ? ` · ${SOURCE_LABELS[l.source] ?? l.source}` : ''}
                        </p>
                        <div className="flex gap-2">
                          <div className="flex-1"><StageSelect lead={l} disabled={saving === l.id} onChange={(s) => changeStatus(l, s)} /></div>
                          <OpenButton lead={l} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

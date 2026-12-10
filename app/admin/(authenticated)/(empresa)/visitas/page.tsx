'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { openProject } from '@/lib/open-project';
import { groupVisitsByDay } from '@/lib/visit-days';

// Agenda de visitas de todos los proyectos de la empresa (administradores y gestores).
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md

interface CompanyVisit {
  id: string;
  projectId: string;
  projectName: string;
  name: string | null;
  phone: string | null;
  start: string;
  end: string;
  status: string;
  notes: string | null;
}

interface VisitasData {
  visits: CompanyVisit[];
  projects: { id: string; name: string }[];
}

type When = 'proximas' | 'pasadas';

const STATUSES: { id: string; label: string }[] = [
  { id: 'agendada', label: 'Agendada' },
  { id: 'confirmada', label: 'Confirmada' },
  { id: 'cancelada', label: 'Cancelada' },
  { id: 'realizada', label: 'Realizada' },
  { id: 'no_vino', label: 'No vino' },
];
const FORBIDDEN = 'Esto es para administradores y gestores de la empresa.';
const CARD = 'rounded-[14px] border border-gray-200 bg-white';
const CONTROL = 'min-h-[44px] rounded-[10px] border border-gray-300 bg-white px-3 text-sm text-gray-900';
const TZ = 'America/Argentina/Buenos_Aires';

const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ });

export default function VisitasPage() {
  const toast = useToast();
  const [when, setWhen] = useState<When>('proximas');
  const [project, setProject] = useState('');
  const [data, setData] = useState<VisitasData | null>(null);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [loadError, setLoadError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [loadedKey, setLoadedKey] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const params = new URLSearchParams({ when });
  if (project) params.set('project', project);
  const key = `${params}#${reload}`;
  const loading = loadedKey !== key;

  useEffect(() => {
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
      .finally(() => { if (!cancelled) setLoadedKey(key); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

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
  const groups = groupVisitsByDay(visits, new Date());
  const tabs: { id: When; label: string }[] = [{ id: 'proximas', label: 'Próximas' }, { id: 'pasadas', label: 'Pasadas' }];

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F5F3EE]">
      <main className="max-w-[900px] mx-auto px-4 py-8 sm:px-10 sm:py-10 flex flex-col gap-6">
        <h1 className="m-0 text-[36px] sm:text-[44px] leading-none font-semibold text-gray-900">Visitas</h1>

        {!forbidden && (
          <div className="flex flex-col sm:flex-row gap-3">
            <div role="tablist" aria-label="Período" className="flex gap-1 rounded-[12px] border border-gray-200 bg-white p-1 self-start">
              {tabs.map((t) => (
                <button
                  key={t.id} type="button" role="tab" aria-selected={when === t.id}
                  onClick={() => setWhen(t.id)}
                  className={`min-h-[44px] px-4 rounded-[9px] text-sm font-semibold whitespace-nowrap ${when === t.id ? 'bg-brand-700 text-white' : 'text-gray-700 hover:bg-gray-50'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <select aria-label="Proyecto" value={project} onChange={(e) => setProject(e.target.value)} className={CONTROL}>
              <option value="">Todos los proyectos</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        )}

        {loadError && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>
            {!forbidden && (
              <button
                type="button" onClick={() => setReload((n) => n + 1)}
                className="min-h-[44px] px-4 rounded-[10px] border border-gray-300 bg-white text-sm font-semibold text-brand-700 hover:bg-gray-50"
              >
                Reintentar
              </button>
            )}
          </div>
        )}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && (
          <div className={`flex flex-col gap-6 ${loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}`}>
            {visits.length === 0 && (
              <p className={`${CARD} m-0 p-5 text-sm text-gray-600`}>
                {when === 'proximas' ? 'No hay visitas próximas.' : 'No hubo visitas en los últimos 60 días.'}
              </p>
            )}
            {groups.map((g) => (
              <section key={g.key} className="flex flex-col gap-3">
                <h2 className="m-0 text-base font-semibold text-gray-900">{g.label}</h2>
                <ul className="m-0 p-0 list-none flex flex-col gap-3">
                  {g.visits.map((v) => {
                    const known = STATUSES.some((s) => s.id === v.status);
                    return (
                      <li key={v.id} className={`${CARD} p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
                        <div className="flex flex-col gap-1 min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-3">
                            <span className="font-semibold text-gray-900 tabular-nums">{fmtTime(v.start)}</span>
                            <span className="font-medium text-gray-900">{v.name || 'Sin nombre'}</span>
                          </div>
                          <div className="text-sm text-gray-600 flex flex-wrap gap-x-3">
                            {v.phone && <a href={`tel:${v.phone}`} className="text-brand-700 hover:underline">{v.phone}</a>}
                            <span>{v.projectName}</span>
                          </div>
                          {v.notes && <p className="m-0 text-sm text-gray-600 break-words">{v.notes}</p>}
                        </div>
                        <div className="flex gap-2 sm:flex-shrink-0">
                          <select
                            aria-label={`Estado de la visita de ${v.name || 'sin nombre'}`}
                            value={v.status} disabled={saving === v.id}
                            onChange={(e) => changeStatus(v, e.target.value)}
                            className={`${CONTROL} flex-1 sm:flex-none disabled:opacity-60`}
                          >
                            {!known && <option value={v.status}>{v.status}</option>}
                            {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                          </select>
                          <button
                            type="button" disabled={opening !== null} onClick={() => open(v)}
                            className="min-h-[44px] px-4 rounded-[10px] border border-gray-300 bg-white text-sm font-semibold text-brand-700 hover:bg-gray-50 disabled:opacity-60"
                          >
                            {opening === v.id ? 'Abriendo…' : 'Abrir'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { withActiveProject } from '@/lib/active-project-context';
import { useToast } from '@/components/ui/ToastProvider';
import type { AdminTourChapter } from '@/lib/project-tour';
import type { ProjectTourSettings, TourLook } from '@/types';

// "Recorrido del proyecto": los capítulos que arma solo el sitio con lo que
// ya está cargado (espacios comunes, amenities, una unidad por tipología).
// Acá se ocultan capítulos, se elige otra unidad para una tipología y el
// estilo del visor; cada cambio se guarda en el momento, como el resto del admin.

/** Sin listas vacías ni el estilo normal; null cuando no queda ningún ajuste (todo automático). */
function compact(s: ProjectTourSettings): ProjectTourSettings | null {
  const out: ProjectTourSettings = {};
  if (s.hidden?.length) out.hidden = s.hidden;
  if (s.representatives && Object.keys(s.representatives).length) out.representatives = s.representatives;
  if (s.look === 'theme') out.look = 'theme';
  return Object.keys(out).length ? out : null;
}

const LOOKS: { value: TourLook; label: string; hint: string }[] = [
  { value: 'glass', label: 'Vidrio', hint: 'Piezas translúcidas sobre la foto. Es el estilo normal.' },
  { value: 'theme', label: 'Colores del sitio', hint: 'El fondo oscuro, el texto y el acento del tema que elegiste en Estilo, como el encabezado del sitio.' },
];

export default function ProjectTourSettingsSection({ activeProjectId, publicHref }: { activeProjectId: string | null; publicHref: string }) {
  const toast = useToast();
  const [chapters, setChapters] = useState<AdminTourChapter[] | null>(null);
  const [settings, setSettings] = useState<ProjectTourSettings>({});
  const settingsRef = useRef<ProjectTourSettings>({});
  /** Lo último que el servidor confirmó. */
  const savedRef = useRef<ProjectTourSettings>({});
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(withActiveProject('/api/admin/project/tour', activeProjectId))
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: { settings: ProjectTourSettings | null; chapters: AdminTourChapter[] }) => {
        if (cancelled) return;
        settingsRef.current = data.settings ?? {};
        savedRef.current = settingsRef.current;
        setSettings(settingsRef.current);
        setChapters(data.chapters);
      })
      .catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [activeProjectId]);

  // Los guardados salen de a uno y cada uno manda lo último que se ve: dos
  // cambios rápidos nunca llegan al revés. Si uno falla y no hay otro detrás,
  // se vuelve a lo último que quedó guardado.
  const send = useCallback(async () => {
    const body = settingsRef.current;
    if (body === savedRef.current) return;
    let ok = false;
    try {
      const res = await fetch(withActiveProject('/api/admin/project', activeProjectId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectTourSettings: compact(body) }),
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    if (ok) {
      savedRef.current = body;
      return;
    }
    if (settingsRef.current === body) {
      settingsRef.current = savedRef.current;
      setSettings(savedRef.current);
    }
    toast('No se pudo guardar el cambio del recorrido.', 'error');
  }, [activeProjectId, toast]);

  const save = useCallback((next: ProjectTourSettings) => {
    settingsRef.current = next;
    setSettings(next);
    queueRef.current = queueRef.current.then(send);
  }, [send]);

  const toggle = (id: string) => {
    const hidden = settingsRef.current.hidden ?? [];
    const nextHidden = hidden.includes(id) ? hidden.filter(h => h !== id) : [...hidden, id];
    save({ ...settingsRef.current, hidden: nextHidden });
  };

  const chooseLook = (look: TourLook) => save({ ...settingsRef.current, look });

  const choose = (key: string, dbId: string) => {
    const reps = { ...(settingsRef.current.representatives ?? {}) };
    if (dbId) reps[key] = dbId;
    else delete reps[key];
    save({ ...settingsRef.current, representatives: reps });
  };

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <h2 className="m-0 text-[15px] font-semibold text-gray-900">Recorrido del proyecto</h2>
          <p className="m-0 text-[13px] text-gray-600">Así lo ve quien toca «Recorrido 360°» en el sitio. Se arma solo con lo que ya cargaste.</p>
        </div>
        <a href={publicHref} target="_blank" rel="noopener noreferrer" className="text-[13px] font-medium text-brand-800 hover:underline shrink-0">
          Ver recorrido ↗
        </a>
      </div>

      {loadError && <p className="m-0 text-[13px] text-red-700">No se pudieron cargar los capítulos del recorrido.</p>}
      {!loadError && chapters === null && (
        <div role="status" aria-label="Cargando" className="flex flex-col gap-2">
          {[0, 1, 2].map(i => <div key={i} className="h-14 rounded-xl bg-gray-100 animate-pulse" />)}
        </div>
      )}
      {chapters?.length === 0 && <p className="m-0 text-[13px] text-gray-600">Todavía no hay recorridos 360° cargados.</p>}

      {chapters && chapters.length > 0 && (
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
          <legend className="mb-2 p-0 text-sm font-semibold text-gray-900">Estilo del visor</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {LOOKS.map(l => {
              const checked = (settings.look ?? 'glass') === l.value;
              return (
                <label
                  key={l.value}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${checked ? 'border-brand-700 bg-brand-50' : 'border-gray-200 hover:border-gray-300'}`}
                >
                  <input type="radio" name="tour-look" className="mt-0.5" checked={checked} onChange={() => chooseLook(l.value)} />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium text-gray-900">{l.label}</span>
                    <span className="text-[12px] leading-snug text-gray-500">{l.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {chapters && chapters.length > 0 && (
        <ol className="m-0 p-0 list-none flex flex-col gap-2">
          {chapters.map((c, i) => {
            const shown = !(settings.hidden ?? []).includes(c.id);
            const t = c.typology;
            return (
              <li key={c.id} className={`rounded-xl border border-gray-200 p-2.5 flex flex-wrap items-center gap-3 ${shown ? '' : 'bg-gray-50'}`}>
                <span className="w-5 text-right text-[12px] tabular-nums text-gray-400">{i + 1}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={c.thumbUrl}
                  alt={`Miniatura de ${c.title}`}
                  loading="lazy"
                  className={`w-20 h-10 rounded-md object-cover bg-gray-100 border border-gray-200 ${shown ? '' : 'opacity-50'}`}
                />
                <div className="flex flex-col min-w-0 flex-1">
                  <span className={`text-sm font-medium truncate ${shown ? 'text-gray-900' : 'text-gray-500'}`}>{c.title}</span>
                  <span className="text-[12px] text-gray-500">{c.nodeCount === 1 ? '1 vista' : `${c.nodeCount} vistas`}</span>
                </div>
                {t && (
                  <select
                    aria-label={`Unidad que se muestra en ${c.title}`}
                    value={settings.representatives?.[t.key] ?? ''}
                    onChange={e => choose(t.key, e.target.value)}
                    className="text-[13px] border border-gray-200 rounded-lg px-2 py-1.5 bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                  >
                    <option value="">{`Automática (${t.autoCode})`}</option>
                    {t.candidates.map(u => <option key={u.dbId} value={u.dbId}>{u.code}</option>)}
                  </select>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={shown}
                  aria-label={`Mostrar ${c.title}`}
                  onClick={() => toggle(c.id)}
                  className={`relative shrink-0 w-11 h-7 rounded-full transition-colors ${shown ? 'bg-brand-700' : 'bg-gray-300'}`}
                >
                  <span className={`absolute top-[3px] w-[22px] h-[22px] rounded-full bg-white shadow transition-[left] ${shown ? 'left-[19px]' : 'left-[3px]'}`} />
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

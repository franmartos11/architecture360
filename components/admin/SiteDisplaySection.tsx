'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { withActiveProject } from '@/lib/active-project-context';
import { useToast } from '@/components/ui/ToastProvider';
import type { SiteDisplay } from '@/types';

// "Cómo se muestra el sitio": los interruptores por proyecto (recorrido,
// plano de unidades, listado, transiciones del 360, asistente en el celular). Cada cambio manda solo su clave y se guarda en
// el momento; el servidor la mezcla con lo que ya estaba guardado.

interface Values {
  projectTour: boolean;
  unitsPlan: 'per-building' | 'combined';
  unitsList: boolean;
  tourTransitions: boolean;
  chatMobile: boolean;
}

interface Payload {
  siteDisplay: SiteDisplay | null;
  resolved: { projectTour: boolean; unitsList: boolean; tourTransitions?: boolean; chatMobile?: boolean };
  status: { offered: boolean; missingImage: boolean; unplaced: { dbId: string; code: string; buildingName: string }[] };
  buildingLabel: string;
  hasPlan: boolean;
}

function Switch({ checked, disabled, label, onChange }: { checked: boolean; disabled?: boolean; label: string; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative shrink-0 w-11 h-7 rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${checked ? 'bg-brand-700' : 'bg-gray-300'}`}
    >
      <span className={`absolute top-[3px] w-[22px] h-[22px] rounded-full bg-white shadow transition-[left] ${checked ? 'left-[19px]' : 'left-[3px]'}`} />
    </button>
  );
}

export default function SiteDisplaySection({ activeProjectId }: { activeProjectId: string | null }) {
  const toast = useToast();
  const [data, setData] = useState<Payload | null>(null);
  const [values, setValues] = useState<Values | null>(null);
  const valuesRef = useRef<Values | null>(null);
  /** Lo último que el servidor confirmó. */
  const savedRef = useRef<Values | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  /** Cuántos cambios lleva cada clave: un fallo solo vuelve atrás si no hubo otro cambio después. */
  const seqRef = useRef<Partial<Record<keyof Values, number>>>({});
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(withActiveProject('/api/admin/project/site-display', activeProjectId))
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((d: Payload) => {
        if (cancelled) return;
        const v: Values = {
          projectTour: d.resolved.projectTour,
          unitsPlan: d.siteDisplay?.unitsPlan === 'combined' ? 'combined' : 'per-building',
          unitsList: d.resolved.unitsList,
          tourTransitions: d.resolved.tourTransitions ?? true,
          chatMobile: d.resolved.chatMobile ?? false,
        };
        valuesRef.current = v;
        savedRef.current = v;
        setValues(v);
        setData(d);
      })
      .catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [activeProjectId]);

  // Los guardados salen de a uno. Si uno falla, esa clave vuelve a lo último
  // confirmado (salvo que ya haya otro cambio de la misma clave detrás).
  const save = useCallback(<K extends keyof Values>(key: K, value: Values[K]) => {
    if (!valuesRef.current || !savedRef.current) return;
    valuesRef.current = { ...valuesRef.current, [key]: value };
    setValues(valuesRef.current);
    const seq = (seqRef.current[key] ?? 0) + 1;
    seqRef.current[key] = seq;
    queueRef.current = queueRef.current.then(async () => {
      let ok = false;
      try {
        const res = await fetch(withActiveProject('/api/admin/project', activeProjectId), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ siteDisplay: { [key]: value } }),
        });
        ok = res.ok;
      } catch {
        ok = false;
      }
      if (ok) {
        savedRef.current = { ...savedRef.current!, [key]: value };
        return;
      }
      if (seqRef.current[key] === seq) {
        valuesRef.current = { ...valuesRef.current!, [key]: savedRef.current![key] };
        setValues(valuesRef.current);
      }
      toast('No se pudo guardar el cambio.', 'error');
    });
  }, [activeProjectId, toast]);

  const label = data?.buildingLabel.toLowerCase() ?? '';
  const missing = data && values?.unitsPlan === 'combined'
    ? data.status.missingImage
      ? 'Falta la imagen compartida.'
      : data.status.unplaced.length > 0
        ? `Faltan ubicar: ${data.status.unplaced.map(u => `${u.code} (${u.buildingName})`).join(', ')}.`
        : null
    : null;

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 flex flex-col gap-4">
      <h2 className="m-0 text-[15px] font-semibold text-gray-900">Cómo se muestra el sitio</h2>

      {loadError && <p className="m-0 text-[13px] text-red-700">No se pudo cargar esta configuración.</p>}
      {!loadError && !data && (
        <div role="status" aria-label="Cargando" className="flex flex-col gap-2">
          {[0, 1].map(i => <div key={i} className="h-14 rounded-xl bg-gray-100 animate-pulse" />)}
        </div>
      )}

      {data && values && (
        <>
          <div className="flex items-start gap-3">
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="text-sm font-semibold text-gray-900">Recorrido del proyecto</span>
              <span className="text-[13px] text-gray-600">Los capítulos 360° de espacios comunes y una unidad por tipología. Apagado, el sitio lleva directo al 360° de cada unidad.</span>
            </div>
            <Switch checked={values.projectTour} label="Recorrido del proyecto" onChange={() => save('projectTour', !values.projectTour)} />
          </div>

          {data.status.offered && (
            <div className="flex flex-col gap-2">
              <span id="site-display-plan" className="text-sm font-semibold text-gray-900">Plano de unidades</span>
              <div role="radiogroup" aria-labelledby="site-display-plan" className="grid gap-2 sm:grid-cols-2">
                {([
                  { value: 'per-building', text: `Una imagen por ${label}` },
                  { value: 'combined', text: 'Todas en una imagen' },
                ] as const).map(o => {
                  const checked = values.unitsPlan === o.value;
                  return (
                    <label
                      key={o.value}
                      className={`flex items-center gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${checked ? 'border-brand-700 bg-brand-50' : 'border-gray-200 hover:border-gray-300'}`}
                    >
                      <input type="radio" name="site-display-plan" checked={checked} onChange={() => save('unitsPlan', o.value)} />
                      <span className="text-sm font-medium text-gray-900">{o.text}</span>
                    </label>
                  );
                })}
              </div>
              {values.unitsPlan === 'combined' && missing && (
                <p className="m-0 text-[13px] text-amber-800">
                  <span>{missing}</span>{' '}
                  <span>{`Mientras tanto el sitio muestra una imagen por ${label}.`}</span>
                </p>
              )}
              {values.unitsPlan === 'combined' && (
                <Link href="/admin/edificios/plano-conjunto" className="text-[13px] font-medium text-brand-800 hover:underline self-start">
                  Cargar imagen y ubicar unidades
                </Link>
              )}
            </div>
          )}

          <div className="flex items-start gap-3">
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="text-sm font-semibold text-gray-900">Listado de unidades</span>
              <span className="text-[13px] text-gray-600">La página con filtros. Apagado, «Unidades» lleva al plano.</span>
              {!data.hasPlan && <span className="text-[12px] text-gray-500">Hace falta un plano cargado para poder apagarlo.</span>}
            </div>
            <Switch checked={values.unitsList} disabled={!data.hasPlan} label="Listado de unidades" onChange={() => save('unitsList', !values.unitsList)} />
          </div>

          <div className="flex items-start gap-3">
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="text-sm font-semibold text-gray-900">Transiciones animadas en el 360°</span>
              <span className="text-[13px] text-gray-600">Al pasar a una vista vecina, la cámara gira y avanza hacia ella. Apagado, cada cambio espera la imagen y hace un fundido simple.</span>
            </div>
            <Switch checked={values.tourTransitions} label="Transiciones animadas en el 360°" onChange={() => save('tourTransitions', !values.tourTransitions)} />
          </div>

          <div className="flex items-start gap-3">
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="text-sm font-semibold text-gray-900">Asistente IA en el celular</span>
              <span className="text-[13px] text-gray-600">El botón del asistente en el celular. Apagado, solo aparece en computadora y tablet.</span>
            </div>
            <Switch checked={values.chatMobile} label="Asistente IA en el celular" onChange={() => save('chatMobile', !values.chatMobile)} />
          </div>
        </>
      )}
    </section>
  );
}

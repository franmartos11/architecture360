'use client';

import { useEffect, useState } from 'react';
import type { FinancingPlan } from '@/lib/financing';
import { SIMULATOR_DEFAULTS, type SimulatorSettings } from '@/lib/mortgage';
import { useLocale } from '@/lib/i18n/client';
import type { Locale } from '@/lib/i18n/locales';

// Configuración de la calculadora del sitio (/api/settings): el simulador
// hipotecario y los planes de pago en pozo. La usan la sección Cotizador, el
// modal de la unidad y el bloque de cuota en celular: un solo pedido por
// proyecto y por carga de página.

export interface CalculatorSettings extends SimulatorSettings {
  financingPlans: FinancingPlan[];
}

const DEFAULTS: CalculatorSettings = { ...SIMULATOR_DEFAULTS, financingPlans: [] };

// Claves `${slug}|${locale}`: en /en los planes vienen traducidos.
const cache = new Map<string, Promise<CalculatorSettings>>();
// Ya resueltos: el siguiente montaje arranca con el valor (sin render vacío,
// así #cotizador existe desde el primer render en navegaciones internas).
const resolved = new Map<string, CalculatorSettings>();

/** Después de guardar en el panel: que la próxima calculadora vuelva a pedir (vista previa al día). */
export function invalidateCalculatorSettings(projectSlug?: string): void {
  if (projectSlug) {
    for (const m of [cache, resolved]) for (const k of [...m.keys()]) if (k.startsWith(`${projectSlug}|`)) m.delete(k);
  } else { cache.clear(); resolved.clear(); }
}

function load(projectSlug: string, locale: Locale): Promise<CalculatorSettings> {
  const key = `${projectSlug}|${locale}`;
  let p = cache.get(key);
  if (!p) {
    p = fetch(`/api/settings?projectSlug=${encodeURIComponent(projectSlug)}${locale === 'es' ? '' : `&locale=${locale}`}`)
      .then(res => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((d: Partial<CalculatorSettings> | null) => {
        const s = { ...DEFAULTS, ...(d ?? {}), financingPlans: Array.isArray(d?.financingPlans) ? d.financingPlans : [] };
        resolved.set(key, s);
        return s;
      })
      .catch(() => {
        cache.delete(key); // que el próximo intento vuelva a pedir
        return DEFAULTS;
      });
    cache.set(key, p);
  }
  return p;
}

/** null mientras carga; si falla, los valores por defecto sin planes. */
export function useCalculatorSettings(projectSlug: string): CalculatorSettings | null {
  const { locale } = useLocale();
  const [settings, setSettings] = useState<CalculatorSettings | null>(() => resolved.get(`${projectSlug}|${locale}`) ?? null);
  useEffect(() => {
    let alive = true;
    load(projectSlug, locale).then(s => { if (alive) setSettings(s); });
    return () => { alive = false; };
  }, [projectSlug, locale]);
  return settings;
}

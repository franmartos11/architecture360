'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { daysSince, lastSignInByCompany } from '@/lib/platform-overview';
import type { AiUsageSummary } from '@/lib/platform-ai-usage';
import type { CompanyRow, Conflict, Person, Summary, SupportState } from './types';
import { useNow, useStaleReload } from '@/lib/use-stale-reload';

/** GET de la API de Plataforma: 401 → login, 404 → /admin/acceso (no es admin de plataforma). */
export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (res.status === 401) { window.location.href = '/admin/login'; throw new Error('401'); }
  if (res.status === 404) { window.location.href = '/admin/acceso'; throw new Error('404'); }
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

/** Qué APIs necesita cada pantalla: solo se piden las marcadas. */
export interface PlatformWants {
  empresas?: boolean;
  personas?: boolean;
  conflictos?: boolean;
  soporte?: boolean;
  /** Uso de IA del mes actual; si falla, queda en null sin avisar. */
  ia?: boolean;
}

/**
 * Lo que el servidor ya cargó. Cada parte presente se usa tal cual: sin pedirla de
 * nuevo al montar. `soporte` e `ia` pueden venir null (son opcionales); `error` es
 * el aviso si la carga del servidor falló.
 */
export interface PlatformInitial {
  empresas?: { companies: CompanyRow[]; summary: Summary };
  personas?: Person[];
  conflictos?: Conflict[];
  soporte?: SupportState | null;
  ia?: AiUsageSummary | null;
  error?: string;
}

/**
 * Datos compartidos de las pantallas de Plataforma. `reload` vuelve a pedir
 * todo menos la IA (que se pide una vez). `ready` es true cuando llegaron
 * las APIs pedidas (la IA y el soporte pueden quedar en null: son opcionales).
 * Con `initial` (lo que armó el servidor) arranca lista y no pide nada al montar;
 * `reload` sigue pidiendo todo, para después de cada cambio. `renderedAt` (cuándo
 * armó el servidor la página): si es vieja (atrás/adelante con el caché del
 * router) recarga una vez al montar, y `now` es esa hora para el primer render
 * (los "hace n días" coinciden al hidratar).
 */
export function usePlatformData(wants: PlatformWants, initial?: PlatformInitial, renderedAt?: number) {
  const [companies, setCompanies] = useState<CompanyRow[] | null>(initial?.empresas?.companies ?? null);
  const [summary, setSummary] = useState<Summary | null>(initial?.empresas?.summary ?? null);
  const [people, setPeople] = useState<Person[] | null>(initial?.personas ?? null);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(initial?.conflictos ?? null);
  const [support, setSupport] = useState<SupportState | null>(initial?.soporte ?? null);
  const [supportLoaded, setSupportLoaded] = useState(initial?.soporte !== undefined);
  const [aiMonthly, setAiMonthly] = useState<AiUsageSummary | null>(initial?.ia ?? null);
  const [loadError, setLoadError] = useState(initial?.error ?? '');
  // `wants` es fijo por pantalla: se lee una sola vez.
  const [w] = useState(wants);
  // Con datos del servidor (o su error) no se pide nada al montar.
  const [seeded] = useState(initial !== undefined);

  const reload = useCallback(() => {
    Promise.all([
      w.empresas ? getJson<{ companies: CompanyRow[]; summary: Summary }>('/api/admin/plataforma/empresas') : null,
      w.personas ? getJson<{ people: Person[] }>('/api/admin/plataforma/personas') : null,
      w.conflictos ? getJson<{ conflicts: Conflict[] }>('/api/admin/plataforma/conflictos') : null,
      // Si el SQL del modo soporte todavía no se corrió, el resto del panel anda igual.
      w.soporte ? getJson<SupportState>('/api/admin/plataforma/soporte').catch(() => null) : null,
    ])
      .then(([c, p, k, sup]) => {
        if (c) { setCompanies(c.companies); setSummary(c.summary); }
        if (p) setPeople(p.people);
        if (k) setConflicts(k.conflicts);
        if (w.soporte) { setSupport(sup); setSupportLoaded(true); }
        setLoadError('');
      })
      .catch((err) => {
        if (err?.message === '401' || err?.message === '404') return;
        console.error(err);
        setLoadError('No se pudo cargar el panel. Probá de nuevo en un rato.');
      });
  }, [w]);

  useEffect(() => {
    if (!seeded) reload();
  }, [reload, seeded]);
  useStaleReload(seeded ? renderedAt : undefined, reload);
  const now = useNow(renderedAt);

  // La tarjeta de IA carga aparte: si falla, no aparece.
  useEffect(() => {
    // Con `initial.ia` (aunque sea null) ya está resuelto; si el servidor no lo trajo, se pide solo, después de pintar.
    if (!w.ia || initial?.ia !== undefined || initial?.error) return;
    let alive = true;
    fetch('/api/admin/plataforma/uso-ia')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setAiMonthly(d); })
      .catch(() => {});
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `initial` es el del primer render
  }, [w]);

  const ready =
    (!w.empresas || companies !== null) &&
    (!w.personas || people !== null) &&
    (!w.conflictos || conflicts !== null) &&
    (!w.soporte || supportLoaded);

  return { companies, summary, people, conflicts: conflicts ?? [], support, aiMonthly, loadError, ready, reload, now };
}

/** Último ingreso por empresa a partir de Personas (null mientras no hay personas), contado desde `now`. */
export function useLastSignIns(people: Person[] | null, now: Date) {
  return useMemo(() => {
    if (!people) return null;
    const last = lastSignInByCompany(people);
    /** Días desde el último ingreso de la empresa; null = nunca. */
    return (companyId: string): number | null => daysSince(last[companyId] ?? null, now);
  }, [people, now]);
}

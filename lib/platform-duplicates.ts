// Posibles empresas repetidas (anti-abuso de la prueba): marca, no bloquea.
// Compara dominio del mail del administrador, ubicación de los proyectos (el
// pin del mapa, no la etiqueta de ciudad) y nombre de la empresa. Spec: docs/superpowers/specs/2026-12-12-prueba-30-dias-design.md §8

export type MotivoRepetida = 'dominio' | 'direccion' | 'nombre';
export interface Repetida { motivo: MotivoRepetida; otraId: string }

const GENERIC_DOMAINS = new Set([
  'gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'icloud.com', 'live.com', 'hotmail.com.ar', 'yahoo.com.ar',
]);

/** Minúsculas, sin acentos y con los espacios juntados; '' si no queda nada. */
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');

function domainOf(email: string | null): string {
  const at = (email ?? '').lastIndexOf('@');
  if (at < 0) return '';
  const d = norm(email!.slice(at + 1));
  return GENERIC_DOMAINS.has(d) ? '' : d;
}

/**
 * Clave "lat,lng" del pin de un proyecto, redondeada a 4 decimales (~11 m);
 * null si le falta alguna coordenada. La etiqueta de ubicación ("Punta del
 * Este, Uruguay") no sirve: es la ciudad y marcaría a todas las de ahí.
 */
export function puntoDeProyecto(latitude: unknown, longitude: unknown): string | null {
  if (latitude == null || longitude == null || latitude === '' || longitude === '') return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  // + 0 convierte -0 en 0, para que -0.00001 y 0.00001 den la misma clave.
  return `${(Math.round(lat * 1e4) / 1e4 + 0).toFixed(4)},${(Math.round(lng * 1e4) / 1e4 + 0).toFixed(4)}`;
}

export function posiblesRepetidas(
  companies: { id: string; name: string; adminEmail: string | null; projectPoints: string[] }[],
): Map<string, Repetida[]> {
  const out = new Map<string, Repetida[]>();
  const add = (id: string, r: Repetida) => {
    const list = out.get(id) ?? [];
    if (!list.some((x) => x.motivo === r.motivo && x.otraId === r.otraId)) list.push(r);
    out.set(id, list);
  };
  const keysOf: Record<MotivoRepetida, (c: (typeof companies)[number]) => string[]> = {
    dominio: (c) => [domainOf(c.adminEmail)],
    direccion: (c) => c.projectPoints,
    nombre: (c) => [norm(c.name)],
  };
  for (const motivo of ['dominio', 'direccion', 'nombre'] as const) {
    const byKey = new Map<string, Set<string>>();
    for (const c of companies) {
      for (const k of keysOf[motivo](c)) {
        if (!k) continue;
        const ids = byKey.get(k) ?? new Set<string>();
        ids.add(c.id);
        byKey.set(k, ids);
      }
    }
    for (const ids of byKey.values()) {
      for (const a of ids) for (const b of ids) if (a !== b) add(a, { motivo, otraId: b });
    }
  }
  return out;
}

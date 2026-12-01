// Aplica las traducciones guardadas (content_translations) al proyecto.
//
// Un campo se reemplaza solo si su traducción salió del castellano que hay
// hoy (misma huella): si la desarrolladora lo cambió, se ve el castellano
// nuevo y cuenta como pendiente hasta que se vuelva a traducir.
// Sin imports de next/react.
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)
import type { Project, TraduccionGuardada } from '@/types';
import type { FinancingPlan } from '@/lib/financing';
import type { Locale } from '@/lib/i18n/locales';
import { huella, recorrerPlanes, recorrerTraducibles } from './campos';

export type { TraduccionGuardada };

type Indice = Map<string, TraduccionGuardada>;

function indexar(traducciones: TraduccionGuardada[] | undefined, locale: Locale): Indice {
  const indice: Indice = new Map();
  for (const t of traducciones ?? []) if (t.locale === locale) indice.set(t.clave, t);
  return indice;
}

/** La traducción de un texto, si está vigente (salió de este mismo castellano). */
function vigente(indice: Indice, clave: string, texto: string): string | undefined {
  const t = indice.get(clave);
  return t && t.fuente_hash === huella(texto) ? t.texto : undefined;
}

/**
 * El proyecto en `locale`, siempre SIN `traducciones` (no viajan al cliente).
 * `pendientes`: campos que todavía se ven en castellano.
 */
export function localizarProyecto(p: Project, locale: Locale): { project: Project; pendientes: number } {
  const { traducciones, ...sinTraducciones } = p;
  if (locale === 'es') return { project: sinTraducciones, pendientes: 0 };

  const indice = indexar(traducciones, locale);
  const project = structuredClone(sinTraducciones);
  let pendientes = 0;
  const pisos = new Map<string, string>();
  recorrerTraducibles(project, ({ clave, texto }, poner) => {
    const t = vigente(indice, clave, texto);
    if (t === undefined) { pendientes++; return; }
    poner(t);
    const piso = clave.match(/^piso:(.+):label$/);
    if (piso) pisos.set(piso[1], t);
  });

  // La cochera de una unidad repite el nombre del piso donde está dibujada.
  if (pisos.size) {
    for (const u of project.units ?? []) {
      for (const spot of u.parkingSpots ?? []) {
        const label = pisos.get(spot.floorId);
        if (label !== undefined) spot.floorLabel = label;
      }
    }
  }
  return { project, pendientes };
}

/** Los planes de pago en `locale` (nombre y nota). */
export function localizarPlanes(planes: FinancingPlan[], traducciones: TraduccionGuardada[], locale: Locale): FinancingPlan[] {
  if (locale === 'es') return planes;
  const indice = indexar(traducciones, locale);
  const copia = structuredClone(planes);
  recorrerPlanes(copia, ({ clave, texto }, poner) => {
    const t = vigente(indice, clave, texto);
    if (t !== undefined) poner(t);
  });
  return copia;
}

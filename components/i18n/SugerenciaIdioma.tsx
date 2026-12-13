'use client';

import { useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { useLocale } from '@/lib/i18n/client';
import { crearT } from '@/lib/i18n/t';
import { hrefOtroIdioma, sinIdioma } from '@/lib/i18n/path';
import type { Locale } from '@/lib/i18n/locales';
import { useProjectBasePath } from '@/lib/project-base-path-context';

// Franja "View this site in English": para quien navega en inglés y cae en la
// versión en castellano de un proyecto que tiene inglés. Nunca redirige.
// El idioma que la persona eligió (selector, link de la franja o cerrarla) se
// guarda acá y la franja no vuelve.
export const IDIOMA_ELEGIDO_KEY = 'atrium:idioma-elegido';

// En inglés a propósito: la leen quienes leen inglés aunque la página esté en castellano.
const t = crearT('en');

const oyentes = new Set<() => void>();
// Si el almacenamiento está bloqueado (Safari privado), al menos dura la sesión.
let elegidoEnSesion: Locale | null = null;

function leer(): string | null {
  try {
    return window.localStorage.getItem(IDIOMA_ELEGIDO_KEY);
  } catch {
    return elegidoEnSesion;
  }
}

export function recordarIdioma(l: Locale) {
  try {
    window.localStorage.setItem(IDIOMA_ELEGIDO_KEY, l);
  } catch {
    elegidoEnSesion = l; // sin almacenamiento: queda solo en memoria
  }
  oyentes.forEach((o) => o());
}

function suscribir(cb: () => void) {
  oyentes.add(cb);
  window.addEventListener('storage', cb);
  return () => {
    oyentes.delete(cb);
    window.removeEventListener('storage', cb);
  };
}

// ¿Navegador en inglés y nada elegido todavía? Booleano: estable entre lecturas.
function corresponde(): boolean {
  const idioma = navigator.languages?.[0] ?? navigator.language ?? '';
  return idioma.toLowerCase().startsWith('en') && leer() === null;
}

export default function SugerenciaIdioma() {
  const { locale, disponibles } = useLocale();
  const pathname = usePathname();
  const base = sinIdioma(useProjectBasePath(), locale);
  // En el servidor siempre oculta: el HTML nunca la trae.
  const quiere = useSyncExternalStore(suscribir, corresponde, () => false);
  if (!quiere || locale !== 'es' || !disponibles.includes('en')) return null;

  return (
    // Superpuesta bajo la barra (z-50) y sobre el contenido: no empuja la portada.
    // El contenedor no captura clics; solo la píldora.
    <div className="pointer-events-none fixed left-0 right-0 top-16 z-40 flex justify-center">
      <div className="pointer-events-auto flex h-8 items-center gap-2 rounded-b-[var(--theme-radius)] border border-t-0 border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 text-[13px] text-[var(--theme-text)]">
        <a
          href={hrefOtroIdioma(pathname, '', base, 'en')}
          hrefLang="en"
          lang="en"
          // La query (?ref=, filtros) se suma al hacer clic, igual que en el selector.
          onClick={(e) => {
            e.currentTarget.href = hrefOtroIdioma(pathname, window.location.search, base, 'en');
            recordarIdioma('en');
          }}
          className="font-semibold text-[var(--theme-accent)] underline underline-offset-4"
        >
          {t('sitio.sugerencia.ver')}
        </a>
        <button
          type="button"
          lang="en"
          aria-label={t('sitio.sugerencia.cerrar')}
          onClick={() => recordarIdioma('es')}
          className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--theme-radius)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text)]"
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
    </div>
  );
}

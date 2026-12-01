'use client';

import { useEffect } from 'react';
import { useT } from '@/lib/i18n/client';
import { useProjectBasePath } from '@/lib/project-base-path-context';

// Error dentro del sitio de un proyecto (una página o sección que falla).
// Queda adentro del layout del proyecto: conserva el tema, el header y el
// idioma, en vez de caer en app/error.tsx (genérico de Atrium, sin nada del
// proyecto). Un error del layout mismo (no se pudo leer el proyecto) sigue
// cayendo en app/error.tsx: este archivo no puede envolver a su propio layout.
export default function ProjectError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  const basePath = useProjectBasePath();
  useEffect(() => { console.error(error); }, [error]);

  return (
    <div className="min-h-[70svh] flex items-center justify-center px-6 py-24 text-[var(--theme-text)]">
      <div className="flex flex-col items-center gap-4 text-center max-w-md">
        <h1 className="m-0 font-[family-name:var(--theme-font-heading)] text-2xl font-semibold">{t('sitio.error.titulo')}</h1>
        <p className="m-0 text-[var(--theme-text-muted)]">{t('sitio.error.texto')}</p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
          <button
            type="button"
            onClick={reset}
            className="h-12 px-6 rounded-full bg-[var(--theme-text)] text-[var(--theme-bg)] font-semibold cursor-pointer hover:opacity-90 transition-opacity"
          >
            {t('sitio.error.reintentar')}
          </button>
          {/* <a> común: después de un error conviene una carga completa. */}
          <a href={basePath || '/'} className="h-12 px-6 rounded-full border border-[var(--theme-border)] inline-flex items-center font-semibold text-[var(--theme-text)] no-underline hover:bg-[var(--theme-text)]/5 transition-colors">
            {t('sitio.error.inicio')}
          </a>
        </div>
      </div>
    </div>
  );
}

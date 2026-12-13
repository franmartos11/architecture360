'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useT } from '@/lib/i18n/client';
import { useProjectBasePath } from '@/lib/project-base-path-context';

// Error al cargar una página del sitio de un proyecto (unidades, recorrido,
// ubicación...) cuando el proyecto sí cargó. Queda dentro del layout del
// proyecto: el comprador sigue viendo la barra, los colores y las fuentes
// de la desarrolladora, y puede ir a otra sección. Si lo que falla es el
// proyecto entero, lo toma app/proyecto/error.tsx.
export default function ProjectPageError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const t = useT();
  const home = useProjectBasePath() || '/';

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <section role="alert" className="min-h-[calc(100dvh-4rem)] flex items-center justify-center px-5 py-16">
      <div className="w-full max-w-md text-center">
        <div
          aria-hidden
          className="mx-auto w-14 h-14 rounded-[var(--theme-radius)] border border-[var(--theme-border)] bg-[var(--theme-surface)] text-[var(--theme-accent)] flex items-center justify-center"
        >
          <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
          </svg>
        </div>

        <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--theme-accent)]">{t('sitio.error.eyebrow')}</p>
        <h1 className="mt-2 font-[family-name:var(--theme-font-heading)] text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-[var(--theme-text)] text-balance">
          {t('sitio.error.titulo')}
        </h1>
        <p className="mt-3 text-sm sm:text-base leading-relaxed text-[var(--theme-text-muted)] text-pretty">{t('sitio.error.texto')}</p>

        <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => unstable_retry()}
            className="h-11 px-5 inline-flex items-center justify-center rounded-[var(--theme-radius)] bg-[var(--theme-accent)] text-[var(--theme-text-on-accent)] text-sm font-medium hover:opacity-90 transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)]"
          >
            {t('sitio.error.reintentar')}
          </button>
          <Link
            href={home}
            className="h-11 px-5 inline-flex items-center justify-center rounded-[var(--theme-radius)] border border-[var(--theme-border)] bg-[var(--theme-surface)] text-[var(--theme-text)] text-sm font-medium hover:border-[var(--theme-accent)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)]"
          >
            {t('sitio.error.inicio')}
          </Link>
        </div>

        {error.digest && (
          <p className="mt-8 text-xs text-[var(--theme-text-muted)]">{t('sitio.error.codigo', { codigo: error.digest })}</p>
        )}
      </div>
    </section>
  );
}

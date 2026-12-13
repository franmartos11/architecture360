'use client';

import { useEffect, useMemo } from 'react';
import { usePathname } from 'next/navigation';
import { crearT } from '@/lib/i18n/t';

// Error al cargar el proyecto entero (falló el layout de [slug]: la base de
// datos no respondió, por ejemplo). No hay tema ni barra del proyecto, así
// que va neutro y a pantalla completa, igual que ./not-found.tsx, y sin
// marca de Atrium: lo ve el comprador. Solo ofrece reintentar: "el inicio"
// sería este mismo proyecto, que es lo que no cargó.
//
// Sin LocaleProvider (lo monta el layout que falló): el idioma sale de la
// dirección, donde el inglés va como segmento /en.
export default function ProjectError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const pathname = usePathname();
  const t = useMemo(() => crearT(/(^|\/)en(\/|$)/.test(pathname ?? '') ? 'en' : 'es'), [pathname]);

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main role="alert" className="fixed inset-0 z-[9999] overflow-y-auto bg-brand-50">
      <div className="min-h-full flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-white border border-brand-200 shadow-sm flex items-center justify-center text-brand-700" aria-hidden>
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
            </svg>
          </div>

          <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-600">{t('sitio.error.eyebrow')}</p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight text-balance">{t('sitio.error.titulo')}</h1>
          <p className="mt-3 text-sm sm:text-base text-gray-600 leading-relaxed text-pretty">{t('sitio.error.texto')}</p>

          <button
            type="button"
            onClick={() => unstable_retry()}
            className="mt-8 h-11 px-5 inline-flex items-center justify-center rounded-lg bg-gray-900 text-white text-sm font-medium hover:bg-gray-800 transition-colors"
          >
            {t('sitio.error.reintentar')}
          </button>

          {error.digest && <p className="mt-8 text-xs text-gray-500">{t('sitio.error.codigo', { codigo: error.digest })}</p>}
        </div>
      </div>
    </main>
  );
}

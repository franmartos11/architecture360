'use client';

import { useEffect } from 'react';
import Link from 'next/link';

// Lo que ve el usuario del panel cuando una sección falla al cargar. Va
// DENTRO del layout (no a pantalla completa como app/error.tsx): la barra
// de arriba y el menú lateral siguen ahí, así puede ir a otra sección sin
// perder el lugar. La usan los error.tsx de cada grupo del panel.
//
// "Reintentar" usa unstable_retry: vuelve a pedir los datos al servidor
// (casi siempre el error viene de ahí: Supabase caído, cuota, timeout).
export default function AdminErrorState({
  error,
  retry,
  backHref = '/admin/proyectos',
  backLabel = 'Ir a Mis proyectos',
  standalone = false,
}: {
  error: Error & { digest?: string };
  retry: () => void;
  backHref?: string;
  backLabel?: string;
  /** Sin menú lateral alrededor (error del nivel de arriba): ocupa el alto y pone el fondo. */
  standalone?: boolean;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div
      className={
        standalone
          ? 'atrium-ui min-h-[calc(100dvh-var(--app-bar-h))] bg-[#F5F3EE] flex items-start sm:items-center justify-center px-4 py-12'
          : 'atrium-ui flex justify-center px-4 py-12 sm:py-20'
      }
    >
      <div role="alert" className="w-full max-w-md rounded-2xl bg-white border border-gray-200 shadow-sm px-6 py-8 sm:px-8 text-center">
        <div className="mx-auto w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center" aria-hidden>
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
          </svg>
        </div>

        <h1 className="mt-5 text-lg font-semibold text-gray-900">No pudimos cargar esta sección</h1>
        <p className="mt-2 text-sm text-gray-600 leading-relaxed text-pretty">
          Suele ser un problema momentáneo. Tus datos están a salvo: lo que ya guardaste no se perdió. Probá de nuevo en unos segundos.
        </p>

        <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => retry()}
            className="h-10 px-4 inline-flex items-center justify-center rounded-lg bg-gray-900 text-white text-sm font-medium hover:bg-gray-800 transition-colors"
          >
            Reintentar
          </button>
          <Link
            href={backHref}
            className="h-10 px-4 inline-flex items-center justify-center rounded-lg bg-white border border-gray-300 text-gray-800 text-sm font-medium hover:bg-gray-50 transition-colors"
          >
            {backLabel}
          </Link>
        </div>

        <p className="mt-6 text-xs text-gray-500">
          Si sigue pasando, avisanos
          {error.digest ? <> con este código: <span className="font-mono text-gray-700 select-all">{error.digest}</span></> : '.'}
        </p>
      </div>
    </div>
  );
}

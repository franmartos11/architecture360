'use client';

import { useEffect, useSyncExternalStore } from 'react';

const sinCambios = () => () => {};

// Último recurso: falló el layout raíz, así que esto reemplaza el documento
// entero (lleva su propio <html> y <body>) y no tiene globals.css, ni
// fuentes, ni Tailwind. Por eso los estilos van en línea y con fuentes del
// sistema. Puede tocarle a un comprador en el sitio de un proyecto, así que
// no menciona a Atrium y solo ofrece reintentar.
export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // El idioma sale del navegador; en el HTML del servidor no se sabe, así
  // que ahí va castellano y React lo corrige al hidratar sin quejarse.
  const en = useSyncExternalStore(
    sinCambios,
    () => navigator.language?.toLowerCase().startsWith('en') ?? false,
    () => false,
  );

  return (
    <html lang={en ? 'en' : 'es'}>
      <body
        style={{
          margin: 0,
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          boxSizing: 'border-box',
          background: '#F5F6F3',
          color: '#1B1E1C',
          fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          textAlign: 'center',
        }}
      >
        <title>{en ? 'Something went wrong' : 'Algo salió mal'}</title>
        <main style={{ maxWidth: 420 }}>
          <div
            aria-hidden
            style={{
              width: 56,
              height: 56,
              margin: '0 auto',
              borderRadius: 16,
              background: '#fff',
              border: '1px solid #DFE3DE',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#37463F',
            }}
          >
            <svg width="28" height="28" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
            </svg>
          </div>
          <h1 style={{ margin: '24px 0 0', fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>
            {en ? 'Something went wrong' : 'Algo salió mal'}
          </h1>
          <p style={{ margin: '12px 0 0', fontSize: 15, lineHeight: 1.6, color: '#5C625E' }}>
            {en
              ? "We couldn't load this page. It's usually a temporary problem — please try again in a few seconds."
              : 'No pudimos cargar esta página. Suele ser un problema momentáneo: probá de nuevo en unos segundos.'}
          </p>
          <button
            type="button"
            onClick={() => unstable_retry()}
            style={{
              marginTop: 28,
              height: 44,
              padding: '0 20px',
              border: 0,
              borderRadius: 8,
              background: '#37463F',
              color: '#fff',
              fontSize: 14,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            {en ? 'Try again' : 'Reintentar'}
          </button>
          {error.digest && (
            <p style={{ margin: '28px 0 0', fontSize: 12, color: '#8A918C' }}>
              {en ? 'Error code' : 'Código de error'}: <span style={{ fontFamily: 'ui-monospace, monospace' }}>{error.digest}</span>
            </p>
          )}
        </main>
      </body>
    </html>
  );
}

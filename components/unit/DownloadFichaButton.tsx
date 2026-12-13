'use client';

import { useState, useSyncExternalStore } from 'react';
import { useTrack } from '@/components/analytics/SiteTracker';
import { currentRef, safeStorage } from '@/lib/analytics/client-state';
import { fichaHref } from '@/lib/ficha/href';
import { useLocale, useT } from '@/lib/i18n/client';

// "Descargar ficha": PDF de la unidad armado en el servidor. El link suma el
// ref de la inmobiliaria por la que llegó el visitante (se lee del navegador
// después de montar), así el QR de la ficha impresa sigue siendo suyo.
// El botón y el PDF siguen el idioma de la página (el link lleva lang=en).
// Spec: docs/superpowers/specs/2026-11-24-ficha-pdf-unidad-design.md
//
// La descarga se hace con fetch y solo se guarda si llega un PDF. Antes era
// un <a download> pelado: si el servidor fallaba o tardaba de más, el
// navegador guardaba la página de error (HTML) como si fuera la ficha.

const noSubscribe = () => () => {};

function DownloadIcon({ className }: { className: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
    </svg>
  );
}

function Spinner({ className }: { className: string }) {
  return (
    <svg className={`${className} animate-spin`} fill="none" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity={0.25} strokeWidth={2.5} />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" />
    </svg>
  );
}

/** Nombre del archivo que manda el servidor (Content-Disposition). */
function fileNameFrom(res: Response, fallback: string): string {
  const m = /filename="?([^";]+)"?/i.exec(res.headers.get('content-disposition') ?? '');
  return m?.[1] || fallback;
}

export default function DownloadFichaButton({ projectSlug, unitDbId, unitName, variant }: {
  projectSlug: string;
  unitDbId: string;
  unitName: string;
  variant: 'desktop' | 'mobile';
}) {
  const track = useTrack();
  const t = useT();
  const { locale } = useLocale();
  // En el servidor no hay ref; en el navegador se lee de localStorage.
  const ref = useSyncExternalStore(noSubscribe, () => currentRef(safeStorage(), Date.now()), () => null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');

  const download = async (href: string) => {
    setState('loading');
    try {
      const res = await fetch(href);
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.includes('application/pdf')) throw new Error(`ficha ${res.status} ${type}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileNameFrom(res, `ficha-${unitName}.pdf`);
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Safari necesita el link vivo un momento después del click.
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setState('idle');
    } catch (err) {
      console.error('[ficha] no se pudo descargar', err);
      setState('error');
    }
  };

  const className = variant === 'mobile'
    ? 'self-start inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-[#D9DCE1] text-[15px] font-semibold aria-busy:opacity-70'
    // Escritorio: el botón secundario del panel de la unidad (ver unit-panel-ui).
    : 'w-full h-10 inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-[#CFC7BC] bg-white text-[#2B2A28] font-medium text-[13px] hover:bg-gray-50 transition-colors aria-busy:opacity-70';
  const iconClass = variant === 'mobile' ? 'w-5 h-5' : 'w-4 h-4';
  const loading = state === 'loading';
  const failed = state === 'error';

  return (
    <>
      <a
        href={fichaHref(projectSlug, unitDbId, ref, locale)}
        download
        onClick={e => {
          // En la primera visita el ref se guarda después del primer render:
          // se vuelve a leer al tocar para que el QR no pierda la inmobiliaria.
          const href = fichaHref(projectSlug, unitDbId, currentRef(safeStorage(), Date.now()), locale);
          e.currentTarget.href = href;
          // Cmd/Ctrl/Shift/clic del medio: lo que el visitante pidió (abrir
          // en otra pestaña, etc.), sin interceptar.
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          if (loading) return;
          track('ficha', { unitId: unitDbId });
          void download(href);
        }}
        aria-busy={loading || undefined}
        className={className}
        aria-label={t('unidad.ficha.descargarAria', { nombre: unitName })}
      >
        {loading ? <Spinner className={iconClass} /> : <DownloadIcon className={iconClass} />}
        {loading ? t('unidad.ficha.generando') : t('unidad.ficha.descargar')}
      </a>
      {failed && (
        <p role="alert" className={`m-0 text-[13px] text-red-700 ${variant === 'mobile' ? 'mt-1.5' : 'mt-1.5 text-center'}`}>
          {t('unidad.ficha.error')}
        </p>
      )}
    </>
  );
}

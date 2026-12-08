'use client';

import { useT } from '@/lib/i18n/client';
import type { TourStop } from '@/lib/project-tour';
import TourTree from './TourTree';
import { MENU_ATTR, TOUR_FOCUS, TOUR_PANEL, type TourNav } from './tour-nav';

const menuMark = { [MENU_ATTR]: '' };

const chevronDown = (open: boolean) => (
  <svg className={`w-4 h-4 shrink-0 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

// Arriba, sobre la foto: dónde está el visitante. En escritorio, el capítulo
// (abre la lista de todo el recorrido), el nombre del ambiente en grande y su
// posición; en el celular, la barra de progreso fina y el capítulo, y la
// lista sale como hoja desde abajo. Pantalla completa, arriba a la derecha.
export default function TourHeader({
  nav,
  menuOpen,
  onMenu,
  back,
  fullscreen,
}: {
  nav: TourNav;
  menuOpen: boolean;
  onMenu: (open: boolean) => void;
  back?: { label: string; onClick: () => void };
  fullscreen: { active: boolean; onToggle: () => void };
}) {
  const t = useT();
  const chapter = nav.chapters[nav.chapterIndex];
  const many = nav.chapters.length > 1;
  const position = t('sitio.recorrido.capituloDe', { n: nav.chapterIndex + 1, total: nav.chapters.length });
  const chapterLabel = many ? `${position} · ${chapter.title}` : chapter.title;
  const pick = (stop: TourStop) => { onMenu(false); nav.go(stop); };
  const fsLabel = t(fullscreen.active ? 'unidad.tour.salirPantallaCompleta' : 'unidad.tour.pantallaCompleta');

  return (
    <>
      {/* Sombra arriba para que el texto se lea sobre fotos claras. */}
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[120px] md:h-[180px] bg-gradient-to-b from-black/55 to-transparent pointer-events-none z-10" />

      <div className="absolute z-20 left-4 right-4 top-3 md:left-8 md:right-auto md:top-7 md:max-w-[520px] flex flex-col gap-2.5 md:gap-1.5">
        {many && (
          <div aria-hidden="true" className="md:hidden flex gap-1">
            {nav.chapters.map(c => (
              <span key={c.id} style={{ flexGrow: c.views.length }} className="basis-0 h-[3px] rounded-full bg-white/30 overflow-hidden">
                <span className="block h-full bg-white" style={{ width: `${c.progress * 100}%` }} />
              </span>
            ))}
          </div>
        )}

        <div className="relative flex items-center gap-2 min-w-0 pr-12 md:pr-0">
          {back && (
            <button
              type="button"
              onClick={back.onClick}
              aria-label={back.label}
              title={back.label}
              className={`shrink-0 w-9 h-9 rounded-full ${TOUR_PANEL} flex items-center justify-center ${TOUR_FOCUS}`}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5M11 18l-6-6 6-6" />
              </svg>
            </button>
          )}
          <button
            type="button"
            {...menuMark}
            onClick={() => onMenu(!menuOpen)}
            aria-expanded={menuOpen}
            aria-label={chapterLabel}
            className={`min-w-0 h-9 px-3.5 rounded-full border border-white/35 bg-black/40 backdrop-blur-md flex items-center gap-2 text-[13px] font-semibold text-white ${TOUR_FOCUS}`}
          >
            {many && (
              <span className="shrink-0 font-medium text-white/80">
                <span className="md:hidden">{`${nav.chapterIndex + 1}/${nav.chapters.length}`}</span>
                <span className="hidden md:inline">{position}</span>
              </span>
            )}
            <span className="truncate">{chapter.title}</span>
            {chevronDown(menuOpen)}
          </button>

          {menuOpen && (
            <div
              {...menuMark}
              role="dialog"
              aria-label={t('sitio.recorrido.capitulos')}
              className={`hidden md:block absolute left-0 top-full mt-2 w-[360px] max-h-[min(70vh,560px)] overflow-y-auto rounded-[18px] p-2.5 shadow-[0_18px_40px_rgba(0,0,0,.4)] ${TOUR_PANEL}`}
            >
              <TourTree nav={nav} onPick={pick} size="sm" />
            </div>
          )}
        </div>

        <h1 aria-live="polite" className="hidden md:block m-0 text-[40px] leading-[1.15] font-bold text-white [text-shadow:0_2px_12px_rgba(0,0,0,.45)] truncate">
          {nav.viewName}
        </h1>
        <p className="hidden md:block m-0 text-sm text-white/90 [text-shadow:0_1px_8px_rgba(0,0,0,.5)]">
          {`${t('sitio.recorrido.ambienteDe', { n: nav.viewIndex + 1, total: chapter.views.length })} · ${t('sitio.recorrido.arrastra')}`}
        </p>
      </div>

      <button
        type="button"
        onClick={fullscreen.onToggle}
        aria-label={fsLabel}
        title={fsLabel}
        className={`absolute z-20 right-4 top-[23px] w-10 h-10 md:right-8 md:top-7 md:w-12 md:h-12 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md text-white flex items-center justify-center transition-colors ${TOUR_FOCUS}`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={fullscreen.active ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
        </svg>
      </button>

      {/* Celular: la lista como hoja desde abajo. */}
      {menuOpen && (
        <div className="md:hidden absolute inset-0 z-40 bg-black/55 flex flex-col justify-end animate-[fade-in_200ms_ease-out]">
          <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => onMenu(false)} className="flex-1" />
          <div
            {...menuMark}
            role="dialog"
            aria-modal="true"
            aria-label={t('sitio.recorrido.recorrido')}
            className="max-h-[80%] overflow-y-auto rounded-t-[22px] bg-[color-mix(in_srgb,var(--theme-bg-alt)_75%,#000)] text-[var(--theme-text-on-dark)] px-4 pt-2.5 pb-6 flex flex-col gap-2"
          >
            <span aria-hidden="true" className="self-center w-10 h-1 rounded-full bg-white/30" />
            <div className="flex items-center justify-between">
              <span className="text-lg font-bold">{t('sitio.recorrido.recorrido')}</span>
              <button
                type="button"
                onClick={() => onMenu(false)}
                aria-label={t('sitio.recorrido.cerrar')}
                className={`w-11 h-11 rounded-full bg-white/[.08] flex items-center justify-center ${TOUR_FOCUS}`}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <TourTree nav={nav} onPick={pick} size="md" />
          </div>
        </div>
      )}
    </>
  );
}

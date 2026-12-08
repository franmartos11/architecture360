'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useT } from '@/lib/i18n/client';
import { Pill, ArrowIcon } from '@/components/project-landing/ui';
import { MENU_ATTR, TOUR_FOCUS, TOUR_PANEL, type TourNav } from './tour-nav';

const chevron = (dir: 'prev' | 'next') => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === 'prev' ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} />
  </svg>
);

/** El botón de acento (el "Contactar" del menú) con la flecha en círculo. */
function AccentButton({ onClick, children, block = false }: { onClick: () => void; children: ReactNode; block?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`nav-cta h-12 pl-5 pr-1.5 gap-3 text-[15px] font-semibold whitespace-nowrap ${block ? 'w-full justify-between' : 'shrink-0'} ${TOUR_FOCUS}`}
    >
      <span className="truncate">{children}</span>
      <span className="w-9 h-9 shrink-0 rounded-full bg-[var(--theme-bg-alt)] text-[var(--theme-text-on-dark)] flex items-center justify-center">
        <ArrowIcon size={14} />
      </span>
    </button>
  );
}

interface DockProps {
  nav: TourNav;
  onContact?: () => void;
  onAll: () => void;
  menuOpen: boolean;
  /** La tarjeta de la tipología, que en el celular va arriba del dock. */
  unitCard?: ReactNode;
  /** Cuánto ocupa el dock desde el borde de abajo del visor (px), para que el visor ponga lo suyo arriba. */
  onHeight?: (px: number) => void;
}

const DESKTOP_BOTTOM = 28;
const MOBILE_BOTTOM = 16;

/** Siguiente al final de todo: la consulta (si hay) o solo el cierre. */
function EndOfTour({ onContact, block }: { onContact?: () => void; block?: boolean }) {
  const t = useT();
  if (onContact) {
    return (
      <button type="button" onClick={onContact} className={`nav-cta h-12 px-6 text-[15px] font-semibold whitespace-nowrap ${block ? 'w-full' : 'shrink-0'} ${TOUR_FOCUS}`}>
        {t('sitio.recorrido.terminasteConsultar')}
      </button>
    );
  }
  return <span className={`text-sm text-[var(--theme-text-on-dark-muted)] ${block ? 'text-center py-1' : 'shrink-0 px-2'}`}>{t('sitio.recorrido.terminaste')}</span>;
}

// Abajo, el único navegador del recorrido. Escritorio: el progreso por
// capítulo (se puede saltar a cualquiera), las vistas del capítulo y
// Siguiente, que siempre está: la vista que sigue, el capítulo que sigue (en
// el color de acento) o, al final, la consulta. Celular: ‹ ambiente ›, que
// abre la lista completa, y el salto de capítulo en un botón ancho.
export default function TourDock({ nav, onContact, onAll, menuOpen, unitCard, onHeight }: DockProps) {
  const t = useT();
  const chapter = nav.chapters[nav.chapterIndex];
  const many = nav.chapters.length > 1;
  const desktopRef = useRef<HTMLDivElement>(null);
  const mobileRef = useRef<HTMLDivElement>(null);
  // Se mide el que se ve (el otro está oculto y mide 0).
  const onHeightRef = useRef(onHeight);
  useEffect(() => { onHeightRef.current = onHeight; });
  useEffect(() => {
    const desktop = desktopRef.current;
    const mobile = mobileRef.current;
    if (!desktop || !mobile || typeof ResizeObserver === 'undefined') return;
    const measure = () => onHeightRef.current?.(Math.max(
      desktop.offsetHeight ? desktop.offsetHeight + DESKTOP_BOTTOM : 0,
      mobile.offsetHeight ? mobile.offsetHeight + MOBILE_BOTTOM : 0,
    ));
    const observer = new ResizeObserver(measure);
    observer.observe(desktop);
    observer.observe(mobile);
    return () => observer.disconnect();
  }, []);

  // La vista actual siempre a la vista en la fila (con muchas, scrollea).
  const chipsRef = useRef<HTMLDivElement>(null);
  const current = chapter.views[nav.viewIndex]?.stop.nodeId;
  useEffect(() => {
    chipsRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [current]);

  const prevLabel = nav.prev ? t('resto.tour.minimapa.anterior', { nombre: nav.prev.name }) : t('sitio.recorrido.anterior');
  const goPrev = () => nav.prev && nav.go(nav.prev);
  const goNext = () => nav.next && nav.go(nav.next);
  const nextTitle = nav.next ? nav.chapters[nav.next.chapterIndex]?.title ?? '' : '';
  const nextView = nav.nextKind === 'view' ? nav.next : undefined;
  const nextIsChapter = nav.nextKind === 'chapter';
  const isEnd = nav.nextKind === 'end';

  return (
    <>
      <div
        ref={desktopRef}
        data-testid="tour-dock"
        className={`hidden md:flex absolute z-20 left-1/2 -translate-x-1/2 bottom-7 w-[min(980px,calc(100%-64px))] flex-col gap-3 rounded-[20px] py-3.5 pr-3.5 pl-[18px] shadow-[0_18px_40px_rgba(0,0,0,.35)] ${TOUR_PANEL}`}
      >
        {many && (
          <div role="group" aria-label={t('sitio.recorrido.capitulos')} className="flex gap-1.5">
            {nav.chapters.map((c, ci) => (
              <button
                key={c.id}
                type="button"
                onClick={() => c.views[0] && nav.go(c.views[0].stop)}
                aria-label={t('sitio.recorrido.irCapitulo', { n: ci + 1, titulo: c.title })}
                aria-current={ci === nav.chapterIndex ? 'true' : undefined}
                style={{ flexGrow: c.views.length }}
                className={`basis-0 min-w-0 flex flex-col gap-1.5 text-left rounded ${TOUR_FOCUS}`}
              >
                <span className="block w-full h-1 rounded-full bg-white/[.18] overflow-hidden">
                  <span className="block h-full rounded-full bg-[var(--theme-accent)] transition-[width] duration-500" style={{ width: `${c.progress * 100}%` }} />
                </span>
                <span className={`text-xs font-semibold truncate ${ci === nav.chapterIndex ? '' : 'text-[var(--theme-text-on-dark-muted)]'}`}>{c.title}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={goPrev}
            disabled={!nav.prev}
            aria-label={prevLabel}
            className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center hover:bg-white/[.16] disabled:opacity-35 disabled:hover:bg-transparent transition-colors ${TOUR_FOCUS}`}
          >
            {chevron('prev')}
          </button>
          <div
            ref={chipsRef}
            role="group"
            aria-label={t('sitio.recorrido.ambientesDe', { titulo: chapter.title })}
            className="flex-1 min-w-0 flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {chapter.views.map(({ stop, state }) => (
              <button
                key={stop.nodeId}
                type="button"
                onClick={() => nav.go(stop)}
                aria-current={state === 'current' ? 'true' : undefined}
                className={`shrink-0 h-11 px-[18px] rounded-full text-[15px] font-semibold whitespace-nowrap transition-colors ${TOUR_FOCUS} ${
                  state === 'current' ? 'bg-[var(--theme-text-on-dark)] text-[var(--theme-bg-alt)]' : 'hover:bg-white/[.16]'
                }`}
              >
                {stop.name}
              </button>
            ))}
          </div>
          {nextView && (
            <Pill variant="light" arrow onClick={goNext} className={`shrink-0 max-w-[40%] [&>span:first-child]:truncate ${TOUR_FOCUS}`}>
              {t('sitio.recorrido.siguiente', { titulo: nextView.name })}
            </Pill>
          )}
          {nextIsChapter && (
            <AccentButton onClick={goNext}>{t('sitio.recorrido.siguienteCapitulo', { titulo: nextTitle })}</AccentButton>
          )}
          {isEnd && <EndOfTour onContact={onContact} />}
        </div>
      </div>

      <div ref={mobileRef} className="md:hidden absolute z-20 inset-x-3 bottom-4 flex flex-col gap-2">
        {unitCard}
        <div data-testid="tour-dock-mobile" className={`rounded-[20px] p-2 flex flex-col gap-2 ${TOUR_PANEL}`}>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={goPrev}
              disabled={!nav.prev}
              aria-label={prevLabel}
              className={`shrink-0 w-11 h-11 rounded-full bg-white/[.08] flex items-center justify-center disabled:opacity-35 ${TOUR_FOCUS}`}
            >
              {chevron('prev')}
            </button>
            <button
              type="button"
              {...{ [MENU_ATTR]: '' }}
              onClick={onAll}
              aria-expanded={menuOpen}
              aria-label={t('sitio.recorrido.verTodosAria')}
              className={`flex-1 min-w-0 h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-xl ${TOUR_FOCUS}`}
            >
              <span aria-live="polite" className="max-w-full truncate text-[17px] font-bold">{nav.viewName}</span>
              <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[.06em] uppercase text-[var(--theme-text-on-dark-muted)]">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
                  <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
                </svg>
                {`${t('sitio.recorrido.nDe', { n: nav.viewIndex + 1, total: chapter.views.length })} · ${t('sitio.recorrido.verTodos')}`}
              </span>
            </button>
            {nextView ? (
              <button
                type="button"
                onClick={goNext}
                aria-label={t('sitio.recorrido.siguiente', { titulo: nextView.name })}
                className={`shrink-0 w-11 h-11 rounded-full bg-[var(--theme-text-on-dark)] text-[var(--theme-bg-alt)] flex items-center justify-center ${TOUR_FOCUS}`}
              >
                {chevron('next')}
              </button>
            ) : (
              <span aria-hidden="true" className="shrink-0 w-11" />
            )}
          </div>
          {nextIsChapter && (
            <AccentButton onClick={goNext} block>{t('sitio.recorrido.siguienteCapitulo', { titulo: nextTitle })}</AccentButton>
          )}
          {/* Con la tarjeta de la tipología, la consulta ya está ahí arriba. */}
          {isEnd && <EndOfTour onContact={unitCard ? undefined : onContact} block />}
        </div>
      </div>
    </>
  );
}

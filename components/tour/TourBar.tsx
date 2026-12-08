'use client';

import { useEffect, useRef } from 'react';
import { useT } from '@/lib/i18n/client';
import type { TourStop } from '@/lib/project-tour';
import { MENU_ATTR, TOUR_ACCENT, TOUR_FOCUS, TOUR_GLASS, type TourNav } from './tour-nav';

const menuMark = { [MENU_ATTR]: '' };

/** Lo que ocupa la barra, para lo que va abajo en el visor (ver onLayout). */
export interface TourBarLayout {
  /** Alto desde el borde de abajo del visor hasta arriba de la barra. */
  over: number;
  /**
   * Lo mismo para la columna izquierda (plano) y la derecha (asistente, sol).
   * Si la barra no les pasa por debajo, lo justo para quedar a ras de su borde
   * de abajo (sumándole el margen de 12 que dejan esas piezas).
   */
  left: number;
  right: number;
}

// Columnas de los costados: el plano abierto (244 px) a la izquierda y el
// Asistente IA a la derecha, con su margen. Si la barra centrada les llega,
// esas piezas se apilan arriba de ella (celular, escritorio angosto).
const LEFT_COLUMN = 24 + 244 + 16;
const RIGHT_COLUMN = 24 + 160 + 16;
// Lo que separan esas piezas de lo que tienen abajo (CHROME_GAP del visor).
const SIDE_GAP = 12;

const chevron = (d: string, size: number) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

// Barra fija abajo: ‹ anterior · nombre del ambiente · siguiente ›. Debajo
// del nombre, en chico, capítulo · planta · vista. Tocando el nombre se abre
// el recorrido entero. La › se pinta del acento cuando lo próximo es otro
// capítulo y al final se vuelve "Consultar". Una línea fina en el borde de
// abajo muestra cuánto del recorrido se vio.
export default function TourBar({
  nav,
  onGo,
  sheetOpen,
  onSheet,
  onContact,
  onLayout,
}: {
  nav: TourNav;
  onGo: (stop: TourStop) => void;
  sheetOpen: boolean;
  onSheet: () => void;
  onContact?: () => void;
  onLayout?: (layout: TourBarLayout) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    const box = el?.offsetParent;
    if (!el || !box || !onLayout) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const over = Math.round(b.bottom - r.top);
      const flush = Math.max(0, Math.round(b.bottom - r.bottom) - SIDE_GAP);
      onLayout({
        over,
        left: r.left - b.left < LEFT_COLUMN ? over : flush,
        right: b.right - r.right < RIGHT_COLUMN ? over : flush,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(box);
    return () => observer.disconnect();
  }, [onLayout]);

  const isEnd = nav.nextKind === 'end';
  const isChapter = nav.nextKind === 'chapter';
  const nextLabel = isChapter
    ? t('sitio.recorrido.siguienteCapitulo', { titulo: nav.nextName ?? '' })
    : nav.nextKind === 'view'
      ? t('sitio.recorrido.siguienteVista')
      : t('sitio.recorrido.siguiente', { titulo: nav.nextName ?? '' });
  const chapterName = nav.chapters[nav.chapterIndex]?.name ?? '';
  const round = `w-[54px] h-[54px] md:w-14 md:h-14 rounded-full flex items-center justify-center ${TOUR_FOCUS}`;
  const solid = `${round} shadow-[0_4px_14px_rgba(0,0,0,.2)] transition-transform hover:scale-[1.04]`;

  return (
    <nav
      ref={ref}
      aria-label={t('sitio.recorrido.recorrido')}
      className={`absolute z-30 left-3 right-3 bottom-3 h-[72px] p-2 gap-1.5 grid-cols-[54px_minmax(0,1fr)_54px] md:left-1/2 md:right-auto md:-translate-x-1/2 md:w-[min(600px,calc(100%-48px))] md:bottom-6 md:h-[76px] md:p-2.5 md:gap-2 md:grid-cols-[56px_minmax(0,1fr)_56px] grid items-center rounded-full overflow-hidden ${TOUR_GLASS}`}
    >
      <button
        type="button"
        onClick={() => nav.prev && onGo(nav.prev)}
        disabled={!nav.prev}
        aria-label={nav.prev ? t('sitio.recorrido.anteriorDe', { titulo: nav.prevName ?? '' }) : t('sitio.recorrido.anterior')}
        className={`${round} tour-bubble disabled:opacity-40 disabled:cursor-default`}
      >
        {chevron('m15 6-6 6 6 6', 22)}
      </button>

      <button
        type="button"
        {...menuMark}
        onClick={onSheet}
        aria-expanded={sheetOpen}
        aria-label={t('sitio.recorrido.verTodoElRecorrido', { titulo: nav.roomName })}
        className={`h-[54px] md:h-14 min-w-0 rounded-full px-1.5 md:px-3 flex flex-col items-center justify-center gap-0.5 transition-colors hover:bg-[var(--tour-hover)] ${TOUR_FOCUS}`}
      >
        <span aria-live="polite" className="max-w-full flex items-center gap-1.5 text-base md:text-lg font-bold leading-tight">
          <span className="truncate [font-family:var(--tour-title-font)]">{nav.roomName}</span>
          <span aria-hidden="true" className={`flex shrink-0 text-[var(--tour-fg-muted)] transition-transform ${sheetOpen ? 'rotate-180' : ''}`}>
            {chevron('m6 15 6-6 6 6', 14)}
          </span>
        </span>
        <span className="max-w-full truncate text-[11px] md:text-xs font-medium text-[var(--tour-fg-muted)]">{nav.subline}</span>
      </button>

      {!isEnd && nav.next && (
        <button
          type="button"
          onClick={() => nav.next && onGo(nav.next)}
          aria-label={nextLabel}
          data-kind={nav.nextKind}
          style={isChapter ? { background: TOUR_ACCENT, color: 'var(--tour-on-accent)' } : { background: 'var(--tour-primary)', color: 'var(--tour-on-primary)' }}
          className={solid}
        >
          {chevron('m9 6 6 6-6 6', 22)}
        </button>
      )}
      {isEnd && onContact && (
        <button type="button" onClick={onContact} aria-label={t('sitio.recorrido.consultarPor', { titulo: chapterName })} className={`${solid} bg-[var(--tour-cta)] text-[var(--tour-on-cta)]`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          </svg>
        </button>
      )}
      {isEnd && !onContact && (
        <button type="button" disabled aria-label={t('sitio.recorrido.terminaste')} className={`${round} tour-bubble cursor-default`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5 12 5 5 9-10" />
          </svg>
        </button>
      )}

      {/* La línea va entre las puntas redondas de la barra (su radio: 36 y
          38 px): de punta a punta, la curva la tapaba al principio del
          recorrido y debajo de ‹ quedaba una raya cortada. */}
      <span aria-hidden="true" className="absolute bottom-0 inset-x-[36px] md:inset-x-[38px] h-[3px] rounded-full bg-[var(--tour-track)]">
        <span
          data-testid="tour-progress"
          className="block h-full rounded-full transition-[width] duration-300"
          style={{ width: `${Math.round(nav.progress * 1000) / 10}%`, background: TOUR_ACCENT }}
        />
      </span>
    </nav>
  );
}

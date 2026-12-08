import type { TourStop } from '@/lib/project-tour';

// Lo que muestran el encabezado, el dock y la lista del recorrido: dónde está
// el visitante, qué viene y qué ya vio. Se arma en ProjectTour.

export type ViewState = 'done' | 'current' | 'todo';

export interface TourNavChapter {
  id: string;
  title: string;
  views: { stop: TourStop; state: ViewState }[];
  /** Cuánto del capítulo ya se recorrió, 0–1 (barra de progreso). */
  progress: number;
}

export interface TourNav {
  chapters: TourNavChapter[];
  chapterIndex: number;
  /** Posición de la vista actual dentro de su capítulo (desde 0). */
  viewIndex: number;
  viewName: string;
  prev?: TourStop;
  next?: TourStop;
  /** Qué hace Siguiente: otra vista del capítulo, el capítulo que sigue, o ya no hay más. */
  nextKind: 'view' | 'chapter' | 'end';
  go: (stop: TourStop) => void;
}

/**
 * Fondo de los paneles sobre la foto: el oscuro del tema, sólido, para que
 * se lea sobre cualquier imagen (el vidrio translúcido no alcanzaba).
 */
export const TOUR_PANEL =
  'bg-[color-mix(in_srgb,var(--theme-bg-alt)_65%,#000)]/[.92] backdrop-blur-md border border-white/[.08] text-[var(--theme-text-on-dark)]';

export const TOUR_FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

/** Marca los botones y paneles del menú del recorrido: tocar uno no cuenta como "afuera". */
export const MENU_ATTR = 'data-tour-menu';

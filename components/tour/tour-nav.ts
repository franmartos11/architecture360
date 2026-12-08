import type { TourStop } from '@/lib/project-tour';

// Lo que muestran la barra de abajo y la lista del recorrido: dónde está el
// visitante, qué viene y qué ya vio. Se arma en ProjectTour.

export type ViewState = 'done' | 'current' | 'todo';

export interface TourNavRoom {
  /** Ya resuelto: "Otras vistas" para las que solo tienen nombre de archivo. */
  name: string;
  /** Sigla de la planta ("PB"), si el ambiente está en el plano. */
  floorShort: string | null;
  views: number;
  state: ViewState;
  /** Adonde lleva tocarlo: su primera vista. */
  first: TourStop;
}

export interface TourNavChapter {
  id: string;
  /** "Torre A" en una tipología de varias torres; si no, el título del capítulo. */
  name: string;
  /** La tipología, cuando el nombre es la torre ("Studio"). */
  tag?: string;
  rooms: TourNavRoom[];
  views: number;
}

export interface TourNav {
  chapters: TourNavChapter[];
  chapterIndex: number;
  /** Nombre del ambiente actual (lo grande de la barra). */
  roomName: string;
  /** Debajo, en chico: capítulo · planta · vista n de m. */
  subline: string;
  prev?: TourStop;
  prevName?: string;
  next?: TourStop;
  nextName?: string;
  /** Qué hace ›: otra vista del mismo ambiente, otro ambiente, el capítulo que sigue, o ya no hay más. */
  nextKind: 'view' | 'room' | 'chapter' | 'end';
  /** Cuánto del recorrido entero se vio, 0–1 (la línea del borde de la barra). */
  progress: number;
}

/** Vidrio translúcido con brillo en el borde (ver .tour-glass en globals.css). */
export const TOUR_GLASS = 'tour-glass text-[#1E1F1D]';
export const TOUR_GLASS_STRONG = 'tour-glass-strong text-[#1E1F1D]';

/** Acento del recorrido: el mismo terracota del plano para "dónde estás" y el próximo capítulo. */
export const TOUR_ACCENT = '#C0562F';

export const TOUR_FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E1F1D]';

/** Marca los botones y paneles del menú del recorrido: tocar uno no cuenta como "afuera". */
export const MENU_ATTR = 'data-tour-menu';

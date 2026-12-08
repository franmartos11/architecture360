'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useTransitionRouter } from '@/components/ui/TransitionUtils';
import { useProjectBasePath } from '@/lib/project-base-path-context';
import { useProjectNav } from '@/lib/project-nav-context';
import { useTrack } from '@/components/analytics/SiteTracker';
import { useContactModal } from '@/hooks/useContactModal';
import LeadCaptureModal from '@/components/ui/LeadCaptureModal';
import { useT } from '@/lib/i18n/client';
import { chapterRooms, chapterStartNode, chapterSteps, mergeChapterTours, prefixMiniMap, sceneKey, splitSceneKey, stopIndex, tourStops, type ChapterView, type TourRoom, type TourStop } from '@/lib/project-tour';
import type { SunAzimuths } from '@/lib/sun-position';
import type { TourLook } from '@/types';
import type { TourControl } from './VirtualTour';
import TourBar, { type TourBarLayout } from './TourBar';
import TourSheet from './TourSheet';
import TourTopBar from './TourTopBar';
import TourChatButton from './TourChatButton';
import TourLoading from './TourLoading';
import { MENU_ATTR, TOUR_GLASS, type TourNav, type TourNavChapter } from './tour-nav';

// Mientras llega el código del visor, la misma pantalla de carga que él.
const VirtualTour = dynamic(() => import('./VirtualTour'), { ssr: false, loading: () => <TourLoading /> });

export interface ProjectTourProps {
  projectSlug: string;
  /** 'full': todos los capítulos con su barra; 'single': un capítulo suelto (embed o capítulo oculto). */
  mode: 'full' | 'single';
  chapters: ChapterView[];
  initialChapterId: string;
  initialNodeId?: string;
  sunAzimuths?: SunAzimuths | null;
  showLeads: boolean;
  showStatus: boolean;
  /** Dentro de un iframe del propio sitio: sin barras ni salida. */
  embed?: boolean;
  backHref?: string;
  /** Estilo de las piezas del visor: vidrio (el normal) o los colores del tema del sitio. */
  look?: TourLook;
}

const PREVIEW_PRELOAD_DELAY_MS = 1500;
/** Lo que dura el aviso "Capítulo 2 de 3 · Amenities" al cambiar de capítulo. */
const INTRO_MS = 2600;
/** Alto del Asistente IA y su margen: el sol va arriba de él. */
const CHAT_LIFT = 52 + 12;

/** Una tipología de varias torres se nombra por la torre, con la tipología como etiqueta. */
function chapterName(c: ChapterView): { name: string; tag?: string } {
  return c.typology?.tower ? { name: c.typology.tower, tag: c.typology.modelName } : { name: c.title };
}

/**
 * Las vistas del capítulo solo tienen nombre de archivo (Panorama2): es un
 * solo ambiente sin nombre. En pantalla se nombra por el capítulo y cada
 * vista es "Vista n".
 */
const isUntitled = (rooms: TourRoom[]) => rooms.length === 1 && rooms[0].name === null;

/** "3 ambientes · 5 vistas", o solo "2 vistas" si no hay ambientes con nombre. */
function chapterMeta(t: ReturnType<typeof useT>, rooms: TourRoom[]): string {
  const views = t('sitio.recorrido.vistas', { count: rooms.reduce((n, r) => n + r.nodeIds.length, 0) });
  return isUntitled(rooms) ? views : `${t('sitio.recorrido.ambientes', { count: rooms.length })} · ${views}`;
}

function preload(url: string) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
}

/** El link de la barra de direcciones refleja siempre dónde está el visitante (para compartir). */
function writeUrl(chapterId: string, nodeId: string) {
  const params = new URLSearchParams(window.location.search);
  params.delete('focus');
  params.set('capitulo', chapterId);
  params.set('escena', nodeId);
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params.toString()}`);
}

export default function ProjectTour({
  projectSlug,
  mode,
  chapters,
  initialChapterId,
  initialNodeId,
  sunAzimuths,
  showLeads,
  showStatus,
  embed = false,
  backHref,
  look = 'glass',
}: ProjectTourProps) {
  const t = useT();
  const router = useTransitionRouter();
  const basePath = useProjectBasePath();
  const nav = useProjectNav();
  const inSite = !!nav;
  const track = useTrack();
  const contact = useContactModal();
  useEffect(() => { track('tour'); }, [track]);

  const firstChapter = chapters.find(c => c.id === initialChapterId) ?? chapters[0];
  const [chapterId, setChapterId] = useState(firstChapter.id);
  const [currentNodeId, setCurrentNodeId] = useState(
    initialNodeId && firstChapter.tour.nodes.some(n => n.id === initialNodeId) ? initialNodeId : chapterStartNode(firstChapter.tour),
  );
  // Dónde arranca el visor: fijo, así no se vuelve a armar al moverse.
  const [focusKey] = useState(() => sceneKey(firstChapter.id, currentNodeId));
  const [menuOpen, setMenuOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [intro, setIntro] = useState<number | null>(null);
  const [layout, setLayout] = useState<TourBarLayout | null>(null);
  const controlRef = useRef<TourControl | null>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const index = Math.max(0, chapters.findIndex(c => c.id === chapterId));
  const chapter = chapters[index];
  // En un capítulo suelto, el recorrido es solo ese capítulo.
  const tourChapters = useMemo(() => (mode === 'full' ? chapters : [chapter]), [mode, chapters, chapter]);
  const tourIndex = mode === 'full' ? index : 0;
  const next = mode === 'full' ? chapters[index + 1] : undefined;
  const order = useMemo(() => chapterSteps(chapter), [chapter]);
  const atLastStep = order.length > 0 && currentNodeId === order[order.length - 1];

  // Un solo visor con todos los capítulos: cambiar de capítulo es el mismo
  // fundido que cambiar de ambiente (las escenas van con el capítulo en el id).
  const mergedTour = useMemo(() => mergeChapterTours(tourChapters), [tourChapters]);
  const miniMaps = useMemo(() => tourChapters.map(c => (c.miniMap ? prefixMiniMap(c.miniMap, c.id) : null)), [tourChapters]);
  // Livianas listas: las del capítulo actual y las de sus vecinos.
  const warmNodeIds = useMemo(
    () => tourChapters.slice(Math.max(0, tourIndex - 1), tourIndex + 2).flatMap(c => c.tour.nodes.map(n => sceneKey(c.id, n.id))),
    [tourChapters, tourIndex],
  );

  // Aviso del capítulo nuevo: se va solo.
  const introTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (introTimer.current) clearTimeout(introTimer.current); }, []);

  // El visor avisa cada escena a la que llega (por las flechas de la foto,
  // el dock o la lista): de ahí sale en qué capítulo está el visitante.
  const chapterIdRef = useRef(chapterId);
  const handleNodeChange = useCallback((key: string) => {
    const at = splitSceneKey(key);
    if (!at) return;
    if (at.chapterId !== chapterIdRef.current) {
      chapterIdRef.current = at.chapterId;
      setChapterId(at.chapterId);
      setIntro(chapters.findIndex(c => c.id === at.chapterId));
      if (introTimer.current) clearTimeout(introTimer.current);
      introTimer.current = setTimeout(() => setIntro(null), INTRO_MS);
    }
    setCurrentNodeId(at.nodeId);
    writeUrl(at.chapterId, at.nodeId);
  }, [chapters]);

  // Una sola fila con todas las vistas, ambiente por ambiente: ‹ y › la
  // recorren de punta a punta, cruzando capítulos.
  const stops = useMemo(() => tourStops(tourChapters), [tourChapters]);
  const rooms = useMemo(() => tourChapters.map(c => chapterRooms(c)), [tourChapters]);
  const go = useCallback((stop: TourStop) => {
    controlRef.current?.goTo(sceneKey(stop.chapterId, stop.nodeId));
  }, []);

  const tourNav = useMemo<TourNav>(() => {
    const at = Math.max(0, stopIndex(stops, chapter.id, currentNodeId));
    const here = stops[at];
    const prev = stops[at - 1];
    const following = stops[at + 1];
    const titles = tourChapters.map(chapterName);
    // Para ‹ y ›: el ambiente de la vista, o "Vista n" si no tiene nombre.
    const stopName = (s: TourStop) => rooms[s.chapterIndex][s.room]?.name ?? t('sitio.recorrido.vistaN', { n: s.view + 1 });
    // Lo grande de la barra: el ambiente; sin nombre, "Otras vistas" o, si
    // el capítulo entero es así, el capítulo.
    const roomTitle = (s: TourStop) => rooms[s.chapterIndex][s.room]?.name
      ?? (isUntitled(rooms[s.chapterIndex]) ? titles[s.chapterIndex].name : t('sitio.recorrido.otrasVistas'));
    const stateOf = (xs: { i: number }[]) =>
      xs.some(x => x.i === at) ? 'current' as const : xs.every(x => x.i < at) ? 'done' as const : 'todo' as const;

    const navChapters: TourNavChapter[] = tourChapters.map((c, ci) => {
      const own = stops.map((s, i) => ({ s, i })).filter(x => x.s.chapterIndex === ci);
      const navRooms = isUntitled(rooms[ci])
        ? own.map(x => ({ name: stopName(x.s), floorShort: null, views: 1, state: stateOf([x]), first: x.s }))
        : rooms[ci].flatMap((r, ri) => {
          const mine = own.filter(x => x.s.room === ri);
          if (mine.length === 0) return [];
          return [{ name: r.name ?? t('sitio.recorrido.otrasVistas'), floorShort: r.floor?.short ?? null, views: mine.length, state: stateOf(mine), first: mine[0].s }];
        });
      return { id: c.id, ...titles[ci], meta: chapterMeta(t, rooms[ci]), rooms: navRooms };
    });

    const room = here ? rooms[here.chapterIndex][here.room] : undefined;
    const subline = [
      here && isUntitled(rooms[here.chapterIndex]) ? null : titles[tourIndex]?.name,
      room?.floor?.label,
      here && here.views > 1 ? t('sitio.recorrido.vistaDe', { n: here.view + 1, total: here.views }) : null,
    ].filter(Boolean).join(' · ');
    const nextKind = !following || !here ? 'end' as const
      : following.chapterIndex !== here.chapterIndex ? 'chapter' as const
        : following.room === here.room ? 'view' as const : 'room' as const;

    return {
      chapters: navChapters,
      chapterIndex: tourIndex,
      roomName: here ? roomTitle(here) : '',
      subline,
      prev,
      prevName: prev ? stopName(prev) : undefined,
      next: following,
      nextName: following ? (nextKind === 'chapter' ? titles[following.chapterIndex].name : stopName(following)) : undefined,
      nextKind,
      progress: stops.length ? (at + 1) / stops.length : 0,
    };
  }, [stops, rooms, tourChapters, tourIndex, chapter.id, currentNodeId, t]);

  // Las livianas de todos los capítulos, después de que arrancó la primera
  // escena: así cambiar de capítulo nunca muestra negro.
  useEffect(() => {
    if (mode !== 'full') return;
    const timer = setTimeout(() => {
      const seen = new Set<string>();
      for (const c of chapters) {
        for (const n of c.tour.nodes) {
          if (n.previewUrl && !seen.has(n.previewUrl)) {
            seen.add(n.previewUrl);
            preload(n.previewUrl);
          }
        }
      }
    }, PREVIEW_PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [mode, chapters]);

  // En la última vista del capítulo, la completa de la primera del siguiente.
  useEffect(() => {
    if (!atLastStep || !next) return;
    const start = next.tour.nodes.find(n => n.id === chapterStartNode(next.tour));
    if (start) preload(start.imageUrl);
  }, [atLastStep, next]);

  // Pantalla completa: la del navegador donde se puede (escritorio, Android),
  // que saca también las pestañas y la barra de direcciones. En el iPhone,
  // que no la deja, el recorrido tapa la página (fixed inset-0).
  const fsLeftAt = useRef(0);
  useEffect(() => {
    const onChange = () => {
      const on = !!rootRef.current && document.fullscreenElement === rootRef.current;
      if (!on) fsLeftAt.current = Date.now();
      setFullscreen(on);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = () => {
    const el = rootRef.current;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (!fullscreen && el && document.fullscreenEnabled && typeof el.requestFullscreen === 'function') {
      el.requestFullscreen().catch(() => setFullscreen(true));
    } else {
      setFullscreen(f => !f);
    }
  };
  // La consulta y el chat se abren en la página, fuera del recorrido: en la
  // pantalla completa del navegador no se verían, así que primero se sale.
  const leaveBrowserFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };

  // La lista de capítulos se cierra tocando afuera (los botones que la abren no cuentan).
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(`[${MENU_ATTR}]`)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [menuOpen]);

  const resolvedBackHref = backHref ?? (nav && !nav.explore.hasFacade ? basePath || '/' : `${basePath}/masterplan`);
  useEffect(() => {
    if (embed) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Escape cierra primero lo que esté abierto: la lista, la pantalla completa.
      if (menuOpen) { setMenuOpen(false); return; }
      if (fullscreen) {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else setFullscreen(false);
        return;
      }
      // El navegador sale de su pantalla completa con Escape y la tecla puede
      // llegar después: esa no es para irse del recorrido.
      if (Date.now() - fsLeftAt.current < 500) return;
      // Con un menú o un modal del sitio abierto (el menú, la consulta),
      // Escape es para cerrarlo a él. Lo que abre el visor (el minimapa) no cuenta.
      const open = Array.from(document.querySelectorAll('[aria-expanded="true"], [aria-modal="true"]'));
      if (open.some(el => !viewerRef.current?.contains(el))) return;
      router.push(resolvedBackHref);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [embed, resolvedBackHref, router, menuOpen, fullscreen]);

  // ← y →: lo mismo que ‹ y ›, para presentar el recorrido desde una
  // notebook. No mientras se escribe, con la lista abierta ni con un menú o
  // un modal del sitio abierto (ahí las flechas son de ellos).
  useEffect(() => {
    if (embed || menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input, textarea, select'))) return;
      const open = Array.from(document.querySelectorAll('[aria-expanded="true"], [aria-modal="true"]'));
      if (open.some(el => !viewerRef.current?.contains(el))) return;
      const stop = e.key === 'ArrowRight' ? tourNav.next : tourNav.prev;
      if (!stop) return;
      e.preventDefault();
      go(stop);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [embed, menuOpen, tourNav, go]);

  const showBack = !embed && !inSite;
  const atEnd = tourNav.nextKind === 'end';
  const onContact = showLeads ? () => { leaveBrowserFullscreen(); contact.open(); } : undefined;
  // Con el encabezado del sitio a la vista, su "Contactar" es la consulta.
  const headerContact = !!nav?.showLeads && !fullscreen;
  const introChapter = intro != null ? chapters[intro] : undefined;
  const hasChat = !!nav?.hasChat && !embed;
  const right = layout?.right ?? 12;
  const pick = (stop: TourStop) => { setMenuOpen(false); go(stop); };

  return (
    <div
      ref={rootRef}
      data-tour-look={embed ? undefined : look}
      className={`w-full bg-black overflow-hidden ${embed ? '' : 'tour-ui'} ${
        fullscreen ? 'fixed inset-0 z-[100] h-[100dvh]' : `relative ${embed ? 'h-[100dvh]' : 'h-[calc(100dvh-4rem)]'}`
      }`}
    >
      <div ref={viewerRef} className="absolute inset-0">
        <VirtualTour
          tourData={mergedTour}
          focusNodeId={focusKey}
          warmNodeIds={warmNodeIds}
          miniMap={miniMaps[tourIndex]}
          orientationDegrees={chapter.orientationDegrees}
          sunAzimuths={sunAzimuths}
          onNodeChange={handleNodeChange}
          hideNodeNav={!embed}
          hotspotStyle={embed ? 'classic' : 'pill'}
          miniMapVariant={embed ? undefined : 'glass'}
          controlRef={controlRef}
          chromeBottom={embed || !layout ? undefined : layout.over}
          chromeLeft={embed || !layout ? undefined : layout.left}
          chromeRight={embed || !layout ? undefined : layout.right + (hasChat ? CHAT_LIFT : 0)}
        />
      </div>

      {!embed && (
        <>
          <TourTopBar
            typology={chapter.typology}
            name={chapterName(chapter).name}
            showStatus={showStatus}
            onContact={headerContact ? undefined : onContact}
            back={showBack ? { label: t('resto.tour.volverFachada'), onClick: () => router.push(resolvedBackHref) } : undefined}
            fullscreen={{ active: fullscreen, onToggle: toggleFullscreen }}
          />

          {/* En la fila de arriba solo si entra entre los costados (pantalla ancha);
              si no, justo debajo, para no pisar la disponibilidad. */}
          {introChapter && (
            <div
              key={intro}
              role="status"
              className={`absolute z-30 left-1/2 -translate-x-1/2 top-[72px] md:top-[88px] min-[1360px]:top-6 w-[280px] md:w-auto rounded-[18px] md:rounded-full px-3.5 py-2.5 md:px-[22px] md:py-[13px] flex flex-col md:flex-row items-center md:items-baseline gap-0.5 md:gap-2.5 text-center whitespace-nowrap pointer-events-none animate-[tour-intro_2.6s_ease_forwards] ${TOUR_GLASS}`}
            >
              <span className="text-[11px] md:text-xs text-[var(--tour-fg-muted)]">
                {t('sitio.recorrido.capituloDe', { n: intro! + 1, total: chapters.length })}
              </span>
              <span className="text-base md:text-[15px] font-bold">{chapterName(introChapter).name}</span>
              <span className="text-[11px] md:text-xs text-[var(--tour-fg-muted)]">
                {chapterMeta(t, chapterRooms(introChapter))}
              </span>
            </div>
          )}

          {menuOpen && <TourSheet nav={tourNav} onPick={pick} onClose={() => setMenuOpen(false)} />}

          <TourBar
            nav={tourNav}
            onGo={go}
            sheetOpen={menuOpen}
            onSheet={() => setMenuOpen(o => !o)}
            onContact={atEnd ? onContact : undefined}
            onLayout={setLayout}
          />

          {hasChat && <TourChatButton style={{ bottom: right + 12 }} onOpen={leaveBrowserFullscreen} />}
        </>
      )}

      {showLeads && (
        <LeadCaptureModal
          isOpen={contact.isOpen}
          onClose={contact.close}
          unit={null}
          projectSlug={projectSlug}
          defaultMethod={contact.method}
        />
      )}
    </div>
  );
}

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
import { chapterStartNode, chapterSteps, mergeChapterTours, prefixMiniMap, sceneKey, splitSceneKey, stopIndex, tourStops, type ChapterView, type TourStop } from '@/lib/project-tour';
import type { SunAzimuths } from '@/lib/sun-position';
import type { TourControl } from './VirtualTour';
import TourHeader from './TourHeader';
import TourDock from './TourDock';
import { TourUnitCardDesktop, TourUnitCardMobile } from './TourUnitCard';
import { MENU_ATTR, TOUR_PANEL, type TourNav } from './tour-nav';

const VirtualTour = dynamic(() => import('./VirtualTour'), { ssr: false });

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
}

const PREVIEW_PRELOAD_DELAY_MS = 1500;
/** Lo que dura el aviso "Capítulo 2 de 3 · Amenities" al cambiar de capítulo. */
const INTRO_MS = 2200;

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
  const [chromeBottom, setChromeBottom] = useState<number | undefined>(undefined);
  const controlRef = useRef<TourControl | null>(null);
  const viewerRef = useRef<HTMLDivElement>(null);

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

  // Una sola fila con todas las vistas: Anterior y Siguiente la recorren de
  // punta a punta, cruzando capítulos.
  const stops = useMemo(() => tourStops(tourChapters), [tourChapters]);
  const go = useCallback((stop: TourStop) => {
    controlRef.current?.goTo(sceneKey(stop.chapterId, stop.nodeId));
  }, []);

  const tourNav = useMemo<TourNav>(() => {
    const at = Math.max(0, stopIndex(stops, chapter.id, currentNodeId));
    const here = stops[at];
    const prev = stops[at - 1];
    const following = stops[at + 1];
    const navChapters = tourChapters.map((c, ci) => {
      const views = stops.flatMap((stop, i) => (stop.chapterIndex === ci
        ? [{ stop, state: i === at ? 'current' as const : i < at ? 'done' as const : 'todo' as const }]
        : []));
      const seen = ci < tourIndex ? views.length : ci === tourIndex ? views.findIndex(v => v.state === 'current') + 1 : 0;
      return { id: c.id, title: c.title, views, progress: views.length ? seen / views.length : 0 };
    });
    return {
      chapters: navChapters,
      chapterIndex: tourIndex,
      viewIndex: Math.max(0, navChapters[tourIndex].views.findIndex(v => v.state === 'current')),
      viewName: here?.name ?? '',
      prev,
      next: following,
      nextKind: !following ? 'end' : following.chapterIndex !== here?.chapterIndex ? 'chapter' : 'view',
      go,
    };
  }, [stops, tourChapters, tourIndex, chapter.id, currentNodeId, go]);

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
      if (fullscreen) { setFullscreen(false); return; }
      // Con un menú o un modal del sitio abierto (el menú, la consulta),
      // Escape es para cerrarlo a él. Lo que abre el visor (el minimapa) no cuenta.
      const open = Array.from(document.querySelectorAll('[aria-expanded="true"], [aria-modal="true"]'));
      if (open.some(el => !viewerRef.current?.contains(el))) return;
      router.push(resolvedBackHref);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [embed, resolvedBackHref, router, menuOpen, fullscreen]);

  const showBack = !embed && !inSite;
  const atEnd = tourNav.nextKind === 'end';
  const onContact = showLeads ? () => contact.open() : undefined;
  const introChapter = intro != null ? chapters[intro] : undefined;

  return (
    <div
      className={`w-full bg-black overflow-hidden ${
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
          controlRef={controlRef}
          chromeBottom={embed ? undefined : chromeBottom}
        />
      </div>

      {!embed && (
        <>
          <TourHeader
            nav={tourNav}
            menuOpen={menuOpen}
            onMenu={setMenuOpen}
            back={showBack ? { label: t('resto.tour.volverFachada'), onClick: () => router.push(resolvedBackHref) } : undefined}
            fullscreen={{ active: fullscreen, onToggle: () => setFullscreen(f => !f) }}
          />

          {chapter.typology && (
            <TourUnitCardDesktop typology={chapter.typology} showStatus={showStatus} onContact={onContact} />
          )}

          {introChapter && (
            <div
              key={intro}
              role="status"
              className={`absolute z-30 left-1/2 top-[42%] md:top-[45%] -translate-x-1/2 -translate-y-1/2 w-[260px] md:w-auto rounded-[20px] px-5 py-5 md:px-9 md:py-6 flex flex-col items-center gap-1 md:gap-1.5 text-center pointer-events-none animate-[tour-intro_2.2s_ease_forwards] ${TOUR_PANEL}`}
            >
              <span className="text-[11px] md:text-xs font-semibold uppercase tracking-[.1em] text-[var(--theme-text-on-dark-muted)]">
                {t('sitio.recorrido.capituloDe', { n: intro! + 1, total: chapters.length })}
              </span>
              <span className="text-2xl md:text-[30px] font-bold">{introChapter.title}</span>
              <span className="text-xs md:text-[13px] text-[var(--theme-text-on-dark-muted)]">
                {t('sitio.recorrido.ambientes', { count: chapterSteps(introChapter).length })}
              </span>
            </div>
          )}

          <TourDock
            nav={tourNav}
            onContact={atEnd ? onContact : undefined}
            onAll={() => setMenuOpen(o => !o)}
            menuOpen={menuOpen}
            onHeight={setChromeBottom}
            unitCard={chapter.typology && (
              <TourUnitCardMobile typology={chapter.typology} showStatus={showStatus} onContact={onContact} />
            )}
          />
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

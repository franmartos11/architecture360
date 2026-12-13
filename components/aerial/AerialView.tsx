'use client';

import { useState, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { unitPathSegment } from '@/lib/site-unit';
import { m as motion, AnimatePresence } from 'framer-motion';
import { useRouter } from 'next/navigation';
import Image, { getImageProps } from 'next/image';
import type { Project, AerialSlide, AerialHotspot } from '@/types';
import { shimmerDataUrl } from '@/lib/imagePlaceholder';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import { useProjectBasePath } from '@/lib/project-base-path-context';
import { getProjectTypeConfig } from '@/lib/project-types';

import { pluralize } from '@/lib/units';
import { useProjectNav } from '@/lib/project-nav-context';
import { placePopover, type PopoverSide } from '@/lib/popover-placement';
import { useLocale, useT } from '@/lib/i18n/client';
import { HIGH_QUALITY } from '@/lib/optimized-image';

/** next/image: shimmer mientras carga la foto. */
const BLUR = 'blur' as const;

/** Flecha de la tarjeta hacia el pin, según de qué lado quedó. */
const CARET: Partial<Record<PopoverSide, { className: string; eje: 'left' | 'top' }>> = {
  above: { className: '-translate-x-1/2 top-full border-x-8 border-x-transparent border-t-8 border-t-white', eje: 'left' },
  below: { className: '-translate-x-1/2 bottom-full border-x-8 border-x-transparent border-b-8 border-b-white', eje: 'left' },
  right: { className: '-translate-y-1/2 right-full border-y-8 border-y-transparent border-r-8 border-r-white', eje: 'top' },
  left: { className: '-translate-y-1/2 left-full border-y-8 border-y-transparent border-l-8 border-l-white', eje: 'top' },
};
interface AerialViewProps {
  project: Project;
}

// Celular parado: el mismo corte que la portada (ProjectHero) — desde 640px,
// incluido el celular apaisado, va la foto de siempre. En el servidor no se
// sabe: arranca como computadora y se corrige al hidratar (el <picture> de
// abajo igual baja la foto correcta desde el principio).
const MOBILE_QUERY = '(max-width: 639px)';
const mobileMql = () => (typeof window.matchMedia === 'function' ? window.matchMedia(MOBILE_QUERY) : null);
function subscribeMobile(onChange: () => void) {
  const mql = mobileMql();
  mql?.addEventListener('change', onChange);
  return () => mql?.removeEventListener('change', onChange);
}
function useIsMobile() {
  return useSyncExternalStore(subscribeMobile, () => mobileMql()?.matches ?? false, () => false);
}

export default function AerialView({ project }: AerialViewProps) {
  const basePath = useProjectBasePath();
  // Dentro del sitio del proyecto la barra global reemplaza a la barra
  // propia de la vista, que solo queda fuera de él.
  const inSite = !!useProjectNav();
  const router = useRouter();
  const t = useT();
  const { locale } = useLocale();
  const typeConfig = getProjectTypeConfig(project.projectType, project.saleMode, locale);
  // "casa": es UNA sola, así que el chip de arriba lleva directo a ella y
  // se llama como la casa, no "Unidades" (una lista de 1).
  const singleUnit = !typeConfig.hasUnitStep && project.units[0]
    ? { href: `${basePath}/edificio/${project.units[0].buildingId}/unidad/${unitPathSegment(project.units[0], project.units)}`, label: typeConfig.unitLabel }
    : null;
  const [currentSlide, setCurrentSlide] = useState(0);
  const [activeHotspot, setActiveHotspot] = useState<AerialHotspot | null>(null);
  const [hoveredBuildingId, setHoveredBuildingId] = useState<string | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [userInteracted, setUserInteracted] = useState(false);

  // ── Bloqueo de interacción hasta que cargue el medio y la animación ──
  // Ambas condiciones deben cumplirse para habilitar hover/click en hotspots.
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [animationDone, setAnimationDone] = useState(false);
  const isReady = mediaLoaded && animationDone;

  // Si no se cargó ninguna vista aérea/frontal como slide propio pero sí
  // hay una imagen de masterplan, se arma un slide sintético a partir de
  // ella con un pin por cada edificio (para una casa: un pin al centro,
  // que lleva a la casa). Antes esto era una pantalla vacía sin salida.
  const slides: AerialSlide[] = project.aerialSlides.length > 0
    ? project.aerialSlides
    : project.masterplanImage
      ? [{
          id: 'masterplan-fallback',
          imageUrl: project.masterplanImage,
          label: '',
          hotspots: project.buildings.map((b, i) => ({
            buildingId: b.id,
            x: project.buildings.length === 1 ? 50 : (100 / (project.buildings.length + 1)) * (i + 1),
            y: 55,
          })),
        }]
      : [];

  const slide: AerialSlide | undefined = slides[currentSlide];

  // Con foto para celular, el celular parado la muestra (en vez de la de
  // siempre y del video) con sus propias siluetas, marcadas aparte sobre ella.
  const isMobile = useIsMobile();
  const useMobilePhoto = isMobile && !!slide?.mobileImageUrl;
  const hotspots = slide ? (useMobilePhoto ? slide.mobileHotspots ?? [] : slide.hotspots) : [];

  const building = activeHotspot
    ? project.buildings.find(b => b.id === activeHotspot.buildingId)
    : null;

  // ── Corrección de coordenadas por el recorte de object-cover ──────
  // La foto llena la pantalla completa con object-cover (recorta en vez
  // de deformar), y ese recorte cambia con el tamaño de ventana. Los
  // puntos de los polígonos/hotspots están guardados en % de la imagen
  // ORIGINAL sin recortar, así que hay que recalcular en qué % del
  // contenedor visible cae cada punto, en vivo, cada vez que cambia el
  // tamaño del contenedor o se carga una imagen nueva.
  const containerRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  // Alto real de la tarjeta de la torre (lo mide su ref), para ubicarla
  // donde entre completa — ver placePopover.
  const [popupH, setPopupH] = useState(190);
  const [naturalSize, setNaturalSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handleImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
    setMediaLoaded(true);
  }, []);

  const markVideoLoaded = useCallback((video: HTMLVideoElement) => {
    setNaturalSize({ w: video.videoWidth, h: video.videoHeight });
    setMediaLoaded(true);
  }, []);

  const handleVideoLoad = useCallback((e: React.SyntheticEvent<HTMLVideoElement>) => {
    markVideoLoaded(e.currentTarget);
  }, [markVideoLoaded]);

  // Al entrar navegando desde el menú (sin recargar), a veces el video ya
  // tiene la metadata cuando React engancha onLoadedMetadata y el evento
  // no llega nunca; tampoco el onAnimationComplete de la entrada. Los
  // hotspots quedaban con pointer-events: none para siempre. Por eso se
  // revisa el estado del video al montarlo y, como respaldo, poco después
  // de cada cambio de slide.
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const attachVideo = useCallback((video: HTMLVideoElement | null) => {
    videoRef.current = video;
    if (video && video.readyState >= 1) markVideoLoaded(video);
  }, [markVideoLoaded]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const video = videoRef.current;
      if (video && video.readyState >= 1) markVideoLoaded(video);
      setAnimationDone(true);
    }, 1000);
    return () => clearTimeout(timer);
  }, [currentSlide, markVideoLoaded]);

  const mapPoint = useCallback((px: number, py: number) => {
    const { w: cw, h: ch } = containerSize;
    const { w: nw, h: nh } = naturalSize;
    if (!cw || !ch || !nw || !nh) return { x: px, y: py };

    // Con object-fit: cover, la imagen se escala al mayor factor que
    // cubra ambos ejes del contenedor, y se recorta el sobrante
    // centrado (object-position: center, el default).
    const scale = Math.max(cw / nw, ch / nh);
    const displayedW = nw * scale;
    const displayedH = nh * scale;
    const offsetX = (displayedW - cw) / 2;
    const offsetY = (displayedH - ch) / 2;

    const pixelX = (px / 100) * displayedW - offsetX;
    const pixelY = (py / 100) * displayedH - offsetY;

    return { x: (pixelX / cw) * 100, y: (pixelY / ch) * 100 };
  }, [containerSize, naturalSize]);

  // Reset interacción al cambiar de slide — ajustado durante el render
  // (no en un efecto) comparando contra el valor anterior de currentSlide,
  // como recomienda la doc de React para "adjusting state on a prop change".
  const [prevSlideForReset, setPrevSlideForReset] = useState(currentSlide);
  if (currentSlide !== prevSlideForReset) {
    setPrevSlideForReset(currentSlide);
    setMediaLoaded(false);
    setAnimationDone(false);
    setHoveredBuildingId(null);
  }
  // Pasar de la foto de siempre a la del celular (o al revés: girar el
  // teléfono) cambia la foto y las marcas: la tarjeta abierta queda colgada
  // de un pin que ya no está.
  const [prevMobilePhoto, setPrevMobilePhoto] = useState(useMobilePhoto);
  if (useMobilePhoto !== prevMobilePhoto) {
    setPrevMobilePhoto(useMobilePhoto);
    setActiveHotspot(null);
    setHoveredBuildingId(null);
  }

  // Autoplay carousel
  useEffect(() => {
    if (userInteracted || activeHotspot || slides.length === 0) return;
    const interval = setInterval(() => {
      setCurrentSlide(i => (i + 1) % slides.length);
    }, 5000);
    return () => clearInterval(interval);
  }, [userInteracted, activeHotspot, slides.length]);

  // Close popup on click outside
  const handleBackgroundClick = useCallback(() => {
    setActiveHotspot(null);
  }, [setActiveHotspot]);

  // Navigate to building floor plan — o directo a la casa si es tipo "casa".
  // Solo se usa como onClick: no hace falta memorizarla.
  const handleEnterBuilding = () => {
    if (!activeHotspot) return;
    setIsTransitioning(true);
    setTimeout(() => {
      router.push(singleUnit ? singleUnit.href : `${basePath}/edificio/${activeHotspot.buildingId}`);
    }, 500);
  };

  // Prev/Next slide
  const goNext = useCallback(() => {
    setUserInteracted(true);
    setActiveHotspot(null);
    setCurrentSlide(i => (i + 1) % slides.length);
  }, [slides.length, setUserInteracted, setActiveHotspot, setCurrentSlide]);

  const goPrev = useCallback(() => {
    setUserInteracted(true);
    setActiveHotspot(null);
    setCurrentSlide(i => (i - 1 + slides.length) % slides.length);
  }, [slides.length, setUserInteracted, setActiveHotspot, setCurrentSlide]);

  // Keyboard navigation
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
      if (e.key === 'Escape') setActiveHotspot(null);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goNext, goPrev]);

  // Swipe navigation (mobile) — umbral horizontal para no interferir con
  // el tap sobre un hotspot ni con el scroll vertical de la página.
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }, []);

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) goNext(); else goPrev();
    }
  }, [goNext, goPrev]);

  // Sin vista aérea cargada (proyecto nuevo, o el índice cayó fuera de
  // rango) no hay nada que mostrar acá — antes esto devolvía null y dejaba
  // una pantalla en blanco sin salida, que un visitante lee como que la
  // página se quedó colgada cargando. Va después de todos los hooks (y no
  // donde se calcula `slide`) porque los hooks de React no pueden quedar
  // atrás de un return condicional.
  if (!slide) {
    const aerialLower = typeConfig.aerialLabel.toLowerCase();
    return (
      <div className="w-full min-h-[calc(100dvh-4rem)] flex flex-col items-center justify-center gap-4 bg-white px-4 text-center">
        <p className="text-gray-400 text-sm">{t('resto.aerial.vacio', { vista: aerialLower })}</p>
        <Link href={basePath || '/'} className="text-sm font-medium text-brand-600 hover:text-brand-700">
          {t('resto.aerial.volverA', { nombre: project.name })}
        </Link>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-[calc(100dvh-4rem)] overflow-hidden bg-black transition-all duration-500 ${isTransitioning ? 'scale-110 opacity-0' : 'scale-100 opacity-100'}`}
      onClick={handleBackgroundClick}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* ── Image carousel ─────────────────────────────────────── */}
      <AnimatePresence mode="wait">
        <motion.div
          key={slide.id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6 }}
          className="absolute inset-0"
          onAnimationComplete={(def) => {
            // Solo en la animación de entrada (animate), no en exit
            if (def === 'animate' || (typeof def === 'object' && 'opacity' in (def as object))) {
              setAnimationDone(true);
            }
          }}
        >
          {slide.videoUrl && !useMobilePhoto ? (
            <video
              key={slide.videoUrl}
              ref={attachVideo}
              src={slide.videoUrl}
              poster={slide.imageUrl}
              className="absolute inset-0 w-full h-full object-cover"
              autoPlay
              muted
              loop
              playsInline
              onLoadedMetadata={handleVideoLoad}
            />
          ) : slide.mobileImageUrl ? (
            <SlideFoto
              image={slide.imageUrl}
              imageMobile={slide.mobileImageUrl}
              alt={slide.label}
              onLoad={handleImageLoad}
            />
          ) : (
            <Image
              src={slide.imageUrl}
              alt={slide.label}
              fill
              sizes="100vw" quality={HIGH_QUALITY}
              priority
              placeholder={BLUR}
              blurDataURL={shimmerDataUrl(1920, 1080)}
              className="object-cover"
              draggable={false}
              onLoad={handleImageLoad}
            />
          )}
          {/* Gradient vignette */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-black/20 pointer-events-none" />
        </motion.div>
      </AnimatePresence>

      {/* ── Siluetas de las torres (delimitación) ──────────────────
          El estilo se maneja 100% por estado de React (no CSS :hover)
          para que se comporte igual en mouse y en touch: en celular no
          existe "hover" real, así que si dependiera de :hover el
          resaltado queda pegado de forma inconsistente después de tocar. */}
      {hotspots.some(h => h.polygon && h.polygon.length > 0) && (
        <svg
          className="absolute inset-0 w-full h-full z-10"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{ pointerEvents: isReady ? 'auto' : 'none' }}
        >
          {hotspots.filter(h => h.polygon && h.polygon.length > 0).map(hotspot => {
            const isActive = activeHotspot?.buildingId === hotspot.buildingId;
            const isHovered = isReady && hoveredBuildingId === hotspot.buildingId;
            return (
              <polygon
                key={hotspot.buildingId}
                points={hotspot.polygon!.map(p => { const m = mapPoint(p.x, p.y); return `${m.x},${m.y}`; }).join(' ')}
                fill={isActive ? 'rgba(255,255,255,0.16)' : isHovered ? 'rgba(255,255,255,0.08)' : 'transparent'}
                stroke={isActive || isHovered ? 'rgba(255,255,255,0.85)' : 'transparent'}
                strokeWidth={isActive ? 1.5 : 1}
                vectorEffect="non-scaling-stroke"
                style={{ cursor: isReady ? 'pointer' : 'default', transition: 'fill 0.25s ease-out, stroke 0.25s ease-out, stroke-width 0.25s ease-out' }}
                onMouseEnter={() => { if (isReady) setHoveredBuildingId(hotspot.buildingId); }}
                onMouseLeave={() => { if (isReady) setHoveredBuildingId(null); }}
                onClick={e => {
                  if (!isReady) return;
                  e.stopPropagation();
                  setActiveHotspot(isActive ? null : hotspot);
                }}
                role="button"
                aria-label={t('resto.aerial.seleccionar', { nombre: project.buildings.find(b => b.id === hotspot.buildingId)?.name ?? '' })}
              />
            );
          })}
        </svg>
      )}

      {/* ── Building hotspots ──────────────────────────────────── */}
      {hotspots.map(hotspot => {
        const b = project.buildings.find(b => b.id === hotspot.buildingId);
        const isActive = activeHotspot?.buildingId === hotspot.buildingId;
        const pos = mapPoint(hotspot.x, hotspot.y);

        return (
          <button
            key={hotspot.buildingId}
            className="absolute z-20 group flex items-center justify-center w-11 h-11"
            style={{
              left: `${pos.x}%`,
              top: `${pos.y}%`,
              transform: 'translate(-50%, -50%)',
              pointerEvents: isReady ? 'auto' : 'none',
            }}
            onClick={e => {
              if (!isReady) return;
              e.stopPropagation();
              setActiveHotspot(isActive ? null : hotspot);
            }}
            aria-label={t('resto.aerial.seleccionar', { nombre: b?.name ?? '' })}
          >
            {/* Outer pulse ring — sized to match the dot, not the larger touch target */}
            <span className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full animate-ping opacity-40 ${isActive ? 'bg-white scale-150' : 'bg-white/70'}`} />
            {/* Dot */}
            <span className={`relative flex w-5 h-5 rounded-full border-2 transition-all duration-200 ${isActive ? 'bg-white border-white scale-125' : isReady ? 'bg-black/70 border-white group-hover:bg-white/80 group-hover:scale-110' : 'bg-black/70 border-white'}`} />
            {/* Nombre de la torre: un círculo solo no decía que se podía tocar
                ni qué era. Es parte del botón, así que también se toca. */}
            {!isActive && b?.name && (
              <span className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 whitespace-nowrap px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-sm text-white text-xs font-semibold shadow-lg">
                {b.name}
              </span>
            )}
          </button>
        );
      })}

      {/* ── Building popup ─────────────────────────────────────── */}
      <AnimatePresence>
        {activeHotspot && building && (() => {
          const anchor = mapPoint(activeHotspot.x, activeHotspot.y);
          const place = placePopover({
            anchorX: (anchor.x / 100) * containerSize.w,
            anchorY: (anchor.y / 100) * containerSize.h,
            width: 256,
            height: popupH,
            containerW: containerSize.w,
            containerH: containerSize.h,
          });
          return (
          <div
            className="absolute z-30 pointer-events-none"
            style={{ left: place.left, top: place.top }}
          >
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 300, damping: 20 }}
              className="pointer-events-auto"
              onClick={e => e.stopPropagation()}
            >
              <div
                ref={el => { if (el && el.offsetHeight !== popupH) setPopupH(el.offsetHeight); }}
                className="relative bg-white rounded-2xl shadow-2xl w-64"
              >
              {/* Building name */}
              <div className="px-5 pt-5 pb-4 text-center">
                {/* El proyecto arriba solo si no se llama igual que la torre
                    (Torre I / Torre I repetía lo mismo). */}
                {project.name.trim().toLowerCase() !== building.name.trim().toLowerCase() && (
                  <p className="text-xs text-gray-500 uppercase tracking-widest mb-1">
                    {project.name}
                  </p>
                )}
                <h3 className="text-xl font-bold text-gray-900">
                  {building.name}
                </h3>
                <p className="text-sm text-gray-500 mt-1">
                  {[
                    typeConfig.hasFloorStep ? t('resto.aerial.pisos', { count: building.totalFloors }) : null,
                    project.amenities.length > 0
                      ? project.amenities
                          .filter(a => !a.buildingId || a.buildingId === building.id)
                          .slice(0, 2)
                          .map(a => a.name)
                          .join(' · ')
                      : null,
                  ].filter(Boolean).join(' · ')}
                </p>
              </div>
              {/* Ingresar button */}
              <div className="px-5 pb-5">
                <button
                  onClick={handleEnterBuilding}
                  className="w-full h-11 rounded-xl bg-[var(--theme-accent)] hover:opacity-85 text-[var(--theme-text-on-accent)] font-semibold text-sm transition-opacity duration-200"
                >
                  {t(typeConfig.hasFloorStep ? 'resto.aerial.verPlantas' : 'resto.aerial.verPlano')}
                </button>
              </div>
              {/* Flecha hacia el pin, del lado donde quedó la tarjeta. */}
              {place.caretOffset != null && CARET[place.side] && (
                <div className={`absolute w-0 h-0 ${CARET[place.side]!.className}`} style={{ [CARET[place.side]!.eje]: place.caretOffset }} />
              )}
            </div>
            </motion.div>
          </div>
          );
        })()}
      </AnimatePresence>

      {/* ── Top bar — solo fuera del sitio del proyecto ──────────── */}
      {!inSite && (
      <motion.div
        initial="hidden"
        animate="visible"
        variants={{
          hidden: { opacity: 0 },
          visible: {
            opacity: 1,
            transition: { staggerChildren: 0.15 }
          }
        }}
        className="absolute top-0 left-0 right-0 z-40 flex items-center justify-between gap-2 px-3 sm:px-6 pt-3 sm:pt-6"
      >
        {/* Left: Branding & Controls */}
        <motion.div variants={{ hidden: { opacity: 0, y: -20 }, visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: 'easeOut' } } }} className="min-w-0 flex-1 flex items-center gap-6">
          {/* Nombre del proyecto → inicio del sitio (sin la nav global, es el
              camino de vuelta más obvio). */}
          <Link href={basePath || '/'} className="min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-white" title={t('resto.aerial.irAlInicio', { nombre: project.name })}>
            <h1 className="text-white font-bold text-sm sm:text-lg leading-tight tracking-wide drop-shadow-md truncate">{project.name}</h1>
            <p className="text-white/80 text-[10px] sm:text-xs font-medium tracking-widest uppercase drop-shadow-md truncate">{project.location}</p>
          </Link>
        </motion.div>

        {/* Right: Unidades / Amenities / Ubicación */}
        <motion.div
          variants={{ hidden: { opacity: 0, y: -20 }, visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: 'easeOut' } } }}
          onClick={e => e.stopPropagation()}
          className="flex items-center gap-1.5 sm:gap-3 shrink-0"
        >
          {(singleUnit || project.units.length > 0) && (
            <Link
              href={singleUnit ? singleUnit.href : `${basePath}/unidades`}
              aria-label={singleUnit ? singleUnit.label : pluralize(typeConfig.unitLabel, locale)}
              className="flex items-center gap-2 bg-white/10 backdrop-blur-md border border-white/20 hover:bg-white/20 text-white text-sm font-medium p-2.5 sm:px-4 sm:py-2.5 rounded-xl transition-colors shadow-lg"
            >
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
              </svg>
              <span className="hidden sm:inline">{singleUnit ? singleUnit.label : pluralize(typeConfig.unitLabel, locale)}</span>
            </Link>
          )}
          {project.amenities.length > 0 && (
            <Link
              href={`${basePath}/amenities`}
              aria-label={t('nav.amenities')}
              className="flex items-center gap-2 bg-white/10 backdrop-blur-md border border-white/20 hover:bg-white/20 text-white text-sm font-medium p-2.5 sm:px-4 sm:py-2.5 rounded-xl transition-colors shadow-lg"
            >
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 4.5l7.5 7.5-7.5 7.5m-6-15l7.5 7.5-7.5 7.5" />
              </svg>
              <span className="hidden sm:inline">{t('nav.amenities')}</span>
            </Link>
          )}
          {project.pointsOfInterest.length > 0 && (
            <Link
              href={`${basePath}/ubicacion`}
              aria-label={t('nav.ubicacion')}
              className="flex items-center gap-2 bg-white/10 backdrop-blur-md border border-white/20 hover:bg-white/20 text-white text-sm font-medium p-2.5 sm:px-4 sm:py-2.5 rounded-xl transition-colors shadow-lg"
            >
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
              </svg>
              <span className="hidden sm:inline">{t('nav.ubicacion')}</span>
            </Link>
          )}
        </motion.div>
      </motion.div>
      )}

      {/* ── Controles de la escena: un solo grupo abajo al centro —
          flechas, nombre del ángulo y puntos. Con un solo ángulo no hay a
          dónde ir: las flechas no hacían nada, así que no se muestran. ── */}
      {slides.length > 1 && (
      <div
        onClick={e => e.stopPropagation()}
        className="absolute bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 p-1.5 rounded-2xl bg-[#121312]/[.76] backdrop-blur-md border border-white/[.14]"
      >
        <button
          onClick={goPrev}
          className="w-11 h-11 rounded-[10px] flex items-center justify-center text-white bg-white/[.08] hover:bg-white/15 transition-colors"
          aria-label={t('resto.aerial.anguloAnterior')}
        >
          <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 6-6 6 6 6" />
          </svg>
        </button>
        <div className="flex flex-col items-center gap-1.5 px-3 sm:px-[18px] min-w-[120px] sm:min-w-[150px]">
          <span className="text-[13px] sm:text-sm font-semibold text-white whitespace-nowrap" aria-live="polite">{slide.label}</span>
          {slides.length > 1 && (
            <span className="flex items-center gap-[5px]">
              {slides.map((s, i) => (
                <button
                  key={s.id}
                  onClick={() => { setCurrentSlide(i); setActiveHotspot(null); }}
                  className={`h-1 rounded-sm transition-all duration-200 ${i === currentSlide ? 'w-4 bg-white' : 'w-1 bg-white/40 hover:bg-white/70'}`}
                  aria-label={t('resto.aerial.anguloDe', { nombre: s.label, n: i + 1, total: slides.length })}
                  aria-current={i === currentSlide ? 'true' : undefined}
                />
              ))}
            </span>
          )}
        </div>
        <button
          onClick={goNext}
          className="w-11 h-11 rounded-[10px] flex items-center justify-center text-white bg-white/[.08] hover:bg-white/15 transition-colors"
          aria-label={t('resto.aerial.anguloSiguiente')}
        >
          <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
      </div>
      )}
    </div>
  );
}

// Foto de una vista con versión para celular: un <picture>, como la portada
// (ProjectHero) — el celular parado baja la vertical y desde 640px la de
// siempre; cada uno descarga solo la suya. onLoad avisa el tamaño de la que
// quedó, que es con el que se ubican las siluetas.
function SlideFoto({ image, imageMobile, alt, onLoad }: {
  image: string;
  imageMobile: string;
  alt: string;
  onLoad: (e: React.SyntheticEvent<HTMLImageElement>) => void;
}) {
  const comun = { alt, fill: true, sizes: '100vw', quality: HIGH_QUALITY, priority: true } as const;
  const { props: { srcSet: srcSetPc } } = getImageProps({ ...comun, src: image });
  const { props: { srcSet: srcSetCelu, ...resto } } = getImageProps({ ...comun, src: imageMobile });
  return (
    <picture>
      <source media="(min-width: 640px)" srcSet={srcSetPc} sizes="100vw" />
      <img {...resto} srcSet={srcSetCelu} alt={alt} className="object-cover" draggable={false} onLoad={onLoad} />
    </picture>
  );
}

// ── Reusable small components ────────────────────────────────────
function ControlBtn({ title, onClick, children }: { title: string; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className="w-9 h-9 rounded-full bg-white/90 hover:bg-white shadow flex items-center justify-center text-gray-700 transition-all hover:scale-105"
    >
      {children}
    </button>
  );
}

function PillBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="px-4 py-2 rounded-full bg-white/90 hover:bg-white shadow text-gray-800 text-sm font-medium transition-all hover:scale-105"
    >
      {label}
    </button>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { TourData } from '@/types';
import { buildTourSteps, type MiniMapModel } from '@/lib/tour-minimap';
import { panoramaLevels, neighborImageUrls } from './panorama-levels';
import TourStepper from './TourStepper';
import TourLoading from './TourLoading';
import { isFileName } from '@/lib/project-tour';
import TourMiniMap from './TourMiniMap';
import type { Scene, Viewer } from 'marzipano';
import type { SunAzimuths } from '@/lib/sun-position';
import { useT } from '@/lib/i18n/client';

interface VirtualTourProps {
  imageUrl?: string;
  tourData?: TourData;
  initialView?: {
    yaw: number;
    pitch: number;
    fov: number;
  };
  /** Nodo por el que arrancar el tour (ej. al entrar desde el plano de ambientes) */
  focusNodeId?: string;
  /** Oculta el menú flotante de navegación entre nodos — para cuando el tour vive dentro de otro selector propio (ej. el comparador) */
  hideNodeNav?: boolean;
  /** Grados desde el norte real hacia donde apunta yaw=0 del nodo inicial — sin esto no hay indicador de sol (ver TourOrientationControl) */
  orientationDegrees?: number;
  sunAzimuths?: SunAzimuths | null;
  /** Plano de ubicación chico (ver lib/tour-minimap) — sin esto no hay minimapa. */
  miniMap?: MiniMapModel | null;
  /** Avisa el yaw (radianes) cada vez que se mueve la cámara — para que el admin calibre la dirección de una vista. */
  onYawChange?: (yaw: number) => void;
  /** Botón de pantalla completa, arriba a la derecha. */
  fullscreen?: { active: boolean; onToggle: (next: boolean) => void };
  /** Avisa la escena actual: al arrancar y en cada cambio (ej. para el link compartible del recorrido). */
  onNodeChange?: (nodeId: string) => void;
  /** Para moverse de vista desde afuera (el dock del recorrido) sin volver a montar el visor. */
  controlRef?: MutableRefObject<TourControl | null>;
  /** Alto (px) de la barra que el llamador pone encima, abajo: el minimapa, el sol y el cartel van arriba de ella. */
  chromeBottom?: number;
  /** Lo mismo pero solo para la columna izquierda (minimapa) y la derecha (sol), si la barra no les llega. */
  chromeLeft?: number;
  chromeRight?: number;
  /** 'glass': el minimapa en vidrio, más grande (recorrido del proyecto). */
  miniMapVariant?: 'card' | 'glass';
  /** 'pill': flecha y destino en una sola píldora blanca (recorrido del proyecto). */
  hotspotStyle?: 'classic' | 'pill';
  /**
   * Escenas cuya liviana se carga ya (y queda fijada). Sin esto, todas. El
   * recorrido del proyecto lleva todos los capítulos en un solo visor y fija
   * solo el capítulo actual y sus vecinos; las demás se cargan al llegar.
   */
  warmNodeIds?: string[];
}

export interface TourControl {
  goTo: (nodeId: string) => void;
}

const CHROME_GAP = 12;

const NOTE_HIDE_MS = 5000;

export default function VirtualTour({ imageUrl, tourData, initialView, focusNodeId, hideNodeNav, orientationDegrees, sunAzimuths, miniMap, onYawChange, fullscreen, onNodeChange, controlRef, chromeBottom, chromeLeft, chromeRight, miniMapVariant = 'card', hotspotStyle = 'classic', warmNodeIds }: VirtualTourProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<ReturnType<typeof Object> | null>(null);
  const scenesRef = useRef<Record<string, Scene>>({});
  const [isLoading, setIsLoading] = useState(true);
  const t = useT();
  const [error, setError] = useState(false);
  const [currentNodeId, setCurrentNodeId] = useState<string | null>(focusNodeId || tourData?.initialNodeId || null);
  const sunriseMarkerRef = useRef<HTMLDivElement>(null);
  const sunsetMarkerRef = useRef<HTMLDivElement>(null);
  const currentNote = tourData?.nodes.find(n => n.id === currentNodeId)?.note;
  const [noteVisible, setNoteVisible] = useState(!!currentNote);

  // El cartel del ambiente se muestra de nuevo cada vez que se entra a un
  // nodo con nota (incluso si es el mismo texto de antes, ej. al volver) —
  // se decide acá, durante el render, comparando contra el nodo anterior
  // (mismo patrón que TourOrientationControl) en vez de en un efecto, para
  // no disparar un setState síncrono apenas monta.
  const [noteNodeId, setNoteNodeId] = useState(currentNodeId);
  if (currentNodeId !== noteNodeId) {
    setNoteNodeId(currentNodeId);
    setNoteVisible(!!currentNote);
  }

  // El retiro automático sí es un efecto legítimo: se retira sola a los
  // pocos segundos, no es un elemento persistente como el indicador de sol.
  useEffect(() => {
    if (!noteVisible) return;
    const timer = setTimeout(() => setNoteVisible(false), NOTE_HIDE_MS);
    return () => clearTimeout(timer);
  }, [noteVisible, currentNodeId]);

  // Quien necesita seguir la cámara (cono del minimapa, indicador de sol,
  // calibración del admin) se suscribe acá: se avisa solo cuando Marzipano
  // dice que la vista cambió, en vez de leerla en cada frame.
  const yawListenersRef = useRef(new Set<(yaw: number) => void>());

  // Livianas fijadas a mano (las que tienen y están "tibias"); el visor,
  // además, fija por su cuenta la de la escena que se está mostrando.
  const pinnableRef = useRef(new Set<string>());
  const pinnedRef = useRef(new Set<string>());
  const warmRef = useRef(warmNodeIds);
  useEffect(() => { warmRef.current = warmNodeIds; });

  useEffect(() => {
    let viewer: Viewer | null = null;
    // Si se desmonta (o cambian las props) mientras Marzipano todavía se está
    // cargando, este montaje no crea su visor: si no, quedaría uno huérfano
    // debajo del nuevo, con sus flechas duplicadas y bajando imágenes.
    let cancelled = false;

    async function initMarzipano() {
      if (!containerRef.current) return;

      try {
        const Marzipano = (await import('marzipano')).default;
        if (cancelled || !containerRef.current) return;

        viewer = new Marzipano.Viewer(containerRef.current, {
          controls: {
            mouseViewMode: 'drag',
          },
        });
        // 'viewChange' también sale al cambiar de escena (con la vista nueva).
        const created = viewer;
        created.addEventListener('viewChange', () => {
          const yaw = created.view()?.yaw();
          if (yaw == null) return;
          yawListenersRef.current.forEach(listener => listener(yaw));
        });

        // Una geometría y una fuente por escena: con versión liviana son dos
        // niveles y se fija solo la liviana (ver panorama-levels).
        const sceneParts = (node: { imageUrl: string; previewUrl?: string }) => {
          const l = panoramaLevels(node);
          return {
            source: new Marzipano.ImageUrlSource(tile => ({ url: l.urlFor(tile.z) })),
            geometry: new Marzipano.EquirectGeometry(l.levels),
            pinFirstLevel: l.pin,
          };
        };
        const warm = warmRef.current ? new Set(warmRef.current) : null;
        pinnableRef.current = new Set();
        pinnedRef.current = new Set();
        /** Escena del recorrido: la liviana se fija ya solo si está tibia. */
        const nodeSceneParts = (node: { id: string; imageUrl: string; previewUrl?: string }) => {
          const parts = sceneParts(node);
          if (parts.pinFirstLevel) pinnableRef.current.add(node.id);
          const pin = parts.pinFirstLevel && (!warm || warm.has(node.id));
          if (pin) pinnedRef.current.add(node.id);
          return { ...parts, pinFirstLevel: pin };
        };
        const limiter = Marzipano.RectilinearView.limit.traditional(
          4096,
          100 * Math.PI / 180
        );

        if (tourData && tourData.nodes.length > 0) {
          // Multi-node tour
          tourData.nodes.forEach((node) => {
            const view = new Marzipano.RectilinearView(
              {
                yaw: node.initialView?.yaw ?? 0,
                pitch: node.initialView?.pitch ?? 0,
                fov: node.initialView?.fov ?? Math.PI / 2,
              },
              limiter
            );

            const scene = viewer!.createScene({ ...nodeSceneParts(node), view });

            // Create Link Hotspots
            node.linkHotspots?.forEach((hotspot) => {
              // Un nombre de archivo (Panorama5) no se muestra: la flecha va sola.
              const rawName = tourData.nodes.find(n => n.id === hotspot.targetNodeId)?.name;
              const targetName = rawName && !isFileName(rawName) ? rawName : undefined;
              const el = document.createElement('div');
              el.setAttribute('role', 'button');
              el.setAttribute('tabindex', '0');
              el.setAttribute('aria-label', hotspot.label || `Ir a ${targetName ?? 'siguiente ambiente'}`);
              // Píldora: la flecha y a dónde lleva en un solo botón (si el
              // admin no escribió un texto, el nombre del destino).
              const label = hotspotStyle === 'pill' ? hotspot.label || targetName : hotspot.label;
              el.className = hotspotStyle === 'pill' ? 'link-hotspot link-hotspot--pill' : 'link-hotspot';
              el.innerHTML = hotspotStyle === 'pill'
                ? `<div class="hotspot-pill"><div class="hotspot-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg></div>${label ? '<div class="hotspot-label"></div>' : ''}</div>`
                : `
                <div class="hotspot-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12h15m0 0l-6.75-6.75M19.5 12l-6.75 6.75" />
                  </svg>
                </div>
                ${hotspot.label ? `<div class="hotspot-label">${hotspot.label}</div>` : ''}
              `;
              if (hotspotStyle === 'pill' && label) el.querySelector('.hotspot-label')!.textContent = label;

              const activate = () => {
                const targetScene = scenesRef.current[hotspot.targetNodeId];
                if (targetScene) {
                  // Switch scene
                  targetScene.switchTo({ transitionDuration: 1000 });
                  setCurrentNodeId(hotspot.targetNodeId);

                  // Update view if targets specified
                  if (hotspot.targetYaw !== undefined || hotspot.targetPitch !== undefined) {
                    const targetView = targetScene.view();
                    targetView.setParameters({
                      yaw: hotspot.targetYaw ?? targetView.yaw(),
                      pitch: hotspot.targetPitch ?? targetView.pitch()
                    });
                  }
                }
              };

              el.addEventListener('click', activate);
              el.addEventListener('keydown', (e: KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  activate();
                }
              });

              scene.hotspotContainer().createHotspot(el, { yaw: hotspot.yaw, pitch: hotspot.pitch });
            });

            // Create Info Hotspots
            node.infoHotspots?.forEach((hotspot) => {
              const el = document.createElement('div');
              el.className = 'info-hotspot group';
              el.setAttribute('role', 'button');
              el.setAttribute('tabindex', '0');
              el.setAttribute('aria-label', hotspot.description ? `${hotspot.title}: ${hotspot.description}` : hotspot.title);
              el.innerHTML = `
                <div class="info-icon">i</div>
                <div class="info-tooltip group-hover:opacity-100 group-hover:visible">
                  <h4>${hotspot.title}</h4>
                  ${hotspot.description ? `<p>${hotspot.description}</p>` : ''}
                </div>
              `;
              // En touch no hay :hover confiable — un tap alterna la
              // misma clase que ya controla la visibilidad del tooltip.
              const toggleTooltip = (e: Event) => {
                e.stopPropagation();
                el.classList.toggle('info-hotspot-active');
              };
              el.addEventListener('click', toggleTooltip);
              el.addEventListener('keydown', (e: KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleTooltip(e);
                }
              });
              scene.hotspotContainer().createHotspot(el, { yaw: hotspot.yaw, pitch: hotspot.pitch });
            });

            scenesRef.current[node.id] = scene;
          });

          // Switch to initial scene (respeta el nodo pedido por el llamador, si existe)
          const startNodeId = focusNodeId && scenesRef.current[focusNodeId] ? focusNodeId : tourData.initialNodeId;
          const initialScene = scenesRef.current[startNodeId];
          if (initialScene) {
            initialScene.switchTo({ transitionDuration: 0 });
            setCurrentNodeId(startNodeId);
          }

        } else if (imageUrl) {
          // Legacy single image
          const view = new Marzipano.RectilinearView(
            {
              yaw: initialView?.yaw ?? 0,
              pitch: initialView?.pitch ?? 0,
              fov: initialView?.fov ?? Math.PI / 2,
            },
            limiter
          );
          
          // Una sola imagen: es la que se ve, se fija como siempre.
          const scene = viewer.createScene({ ...sceneParts({ imageUrl }), view, pinFirstLevel: true });
          scene.switchTo({ transitionDuration: 0 });
          scenesRef.current['default'] = scene;
        }

        // Start autorotate after a brief pause
        const autorotate = Marzipano.autorotate({
          yawSpeed: 0.03,
          targetPitch: 0,
          targetFov: Math.PI / 2,
        });

        viewer.setIdleMovement(3000, autorotate);
        viewer.startMovement(autorotate);

        viewerRef.current = viewer;
        setIsLoading(false);
      } catch (err) {
        console.error('Error initializing Marzipano:', err);
        setError(true);
        setIsLoading(false);
      }
    }

    initMarzipano();

    return () => {
      cancelled = true;
      if (viewer && typeof viewer.destroy === 'function') {
        viewer.destroy();
      }
      viewerRef.current = null;
      scenesRef.current = {};
      pinnedRef.current = new Set();
    };
  }, [imageUrl, tourData, initialView, focusNodeId, hotspotStyle]);

  // Cuando cambian las tibias (el recorrido avanzó de capítulo): se fijan
  // las nuevas y se sueltan las que quedaron lejos, sin rearmar el visor.
  const warmKey = warmNodeIds?.join('\n');
  useEffect(() => {
    if (isLoading || error || warmKey === undefined) return;
    const want = new Set(warmKey.split('\n'));
    for (const id of pinnableRef.current) {
      const scene = scenesRef.current[id];
      if (!scene) continue;
      const pinned = pinnedRef.current.has(id);
      if (want.has(id) && !pinned) {
        scene.layer().pinFirstLevel();
        pinnedRef.current.add(id);
      } else if (!want.has(id) && pinned) {
        scene.layer().unpinFirstLevel();
        pinnedRef.current.delete(id);
      }
    }
  }, [warmKey, isLoading, error]);

  // Escena actual → aviso al llamador y precarga de las completas vecinas
  // (destinos de las flechas y la siguiente en el orden de pasos, de a 3).
  const onNodeChangeRef = useRef(onNodeChange);
  useEffect(() => { onNodeChangeRef.current = onNodeChange; }, [onNodeChange]);
  const prefetchedRef = useRef(new Set<string>());
  useEffect(() => {
    if (isLoading || error || !currentNodeId || !tourData) return;
    if (!tourData.nodes.some(n => n.id === currentNodeId)) return;
    onNodeChangeRef.current?.(currentNodeId);
    const order = miniMap ? buildTourSteps(miniMap, tourData.nodes).order : tourData.nodes.map(n => n.id);
    for (const url of neighborImageUrls(tourData, currentNodeId, order)) {
      if (prefetchedRef.current.has(url)) continue;
      prefetchedRef.current.add(url);
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
    }
  }, [currentNodeId, isLoading, error, tourData, miniMap]);

  // Marzipano solo redimensiona su canvas interno cuando cambia la ventana
  // — si el contenedor cambia de tamaño por CSS/flexbox (ej. al arrastrar
  // el divisor del comparador) sin que cambie la ventana, hay que avisarle
  // a mano con updateSize() o la panorámica queda estirada/distorsionada.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const resizeObserver = new ResizeObserver(() => {
      viewerRef.current?.updateSize?.();
    });
    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, []);

  // Reposiciona los marcadores de sol en cada frame según hacia dónde
  // mira la cámara ahora mismo — orientationDegrees ubica el nodo inicial
  // respecto al norte real, sunAzimuths de dónde salen/se ponen el sol ese
  // día; la resta de ambos contra el yaw actual da el ángulo relativo a
  // "lo que tenés justo enfrente" en este momento.
  /** Suscribe a los cambios de yaw (radianes); avisa enseguida el actual si ya hay vista. */
  const subscribeYaw = useCallback((listener: (yaw: number) => void) => {
    const listeners = yawListenersRef.current;
    listeners.add(listener);
    const yaw = viewerRef.current?.view?.()?.yaw();
    if (yaw != null) listener(yaw);
    return () => { listeners.delete(listener); };
  }, []);

  useEffect(() => {
    // Los marcadores se dibujan recién cuando terminó de cargar: ahí se
    // suscribe (y recibe enseguida la vista actual).
    if (!sunAzimuths || orientationDegrees == null || isLoading) return;
    const RAD = Math.PI / 180;
    const DIAL_RADIUS = 26;

    const place = (el: HTMLDivElement | null, azimuth: number, centerBearing: number) => {
      if (!el) return;
      const relative = (((azimuth - centerBearing) % 360) + 360) % 360;
      const rad = relative * RAD;
      const x = DIAL_RADIUS * Math.sin(rad);
      const y = -DIAL_RADIUS * Math.cos(rad);
      el.style.transform = `translate(${x}px, ${y}px)`;
      // No hay oclusión real (no vemos si hay una pared en el medio), pero
      // atenuar lo que queda "detrás" ayuda a leer de un vistazo si el sol
      // está adelante o a espaldas sin tener que interpretar el ángulo.
      el.style.opacity = relative > 90 && relative < 270 ? '0.35' : '1';
    };

    return subscribeYaw(yaw => {
      const yawDeg = (yaw * 180) / Math.PI;
      const centerBearing = ((orientationDegrees + yawDeg) % 360 + 360) % 360;
      place(sunriseMarkerRef.current, sunAzimuths.sunriseAzimuth, centerBearing);
      place(sunsetMarkerRef.current, sunAzimuths.sunsetAzimuth, centerBearing);
    });
  }, [sunAzimuths, orientationDegrees, isLoading, subscribeYaw]);

  // La calibración del admin recibe el yaw por callback (siempre el último que le pasaron).
  const onYawChangeRef = useRef(onYawChange);
  useEffect(() => { onYawChangeRef.current = onYawChange; });
  const wantsYaw = !!onYawChange;
  useEffect(() => {
    if (!wantsYaw) return;
    return subscribeYaw(yaw => onYawChangeRef.current?.(yaw));
  }, [wantsYaw, subscribeYaw]);

  const showNodeNav = !hideNodeNav && !!tourData && tourData.nodes.length > 1 && !isLoading && !error;
  // Fila de ambientes del celular: el elegido queda centrado a la vista.
  const nodeNavRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const nav = nodeNavRef.current;
    if (!nav || !currentNodeId || nav.scrollWidth <= nav.clientWidth) return;
    const el = nav.querySelector<HTMLElement>(`[data-node="${CSS.escape(currentNodeId)}"]`);
    if (el) nav.scrollTo({ left: el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2, behavior: 'smooth' });
  }, [currentNodeId, showNodeNav]);
  const goToNode = (nodeId: string) => {
    const targetScene = scenesRef.current[nodeId];
    if (targetScene && nodeId !== currentNodeId) {
      targetScene.switchTo({ transitionDuration: 1000 });
      setCurrentNodeId(nodeId);
    }
  };
  const goToNodeRef = useRef(goToNode);
  useEffect(() => { goToNodeRef.current = goToNode; });
  useEffect(() => {
    if (!controlRef || isLoading || error) return;
    controlRef.current = { goTo: id => goToNodeRef.current(id) };
    return () => { controlRef.current = null; };
  }, [controlRef, isLoading, error]);
  // Arriba de la barra del llamador, si hay: minimapa, sol y cartel.
  const chromeStyle = chromeBottom != null ? { bottom: chromeBottom + CHROME_GAP } : undefined;
  const sideStyle = (side: number | undefined) => (side != null ? { bottom: side + CHROME_GAP } : chromeStyle);
  const leftStyle = sideStyle(chromeLeft);
  const rightStyle = sideStyle(chromeRight);
  // Recorrido del proyecto: todo lo que flota sobre la foto va en vidrio.
  const glass = miniMapVariant === 'glass';

  const renderFullscreenButton = (size: string) => {
    if (!fullscreen) return null;
    const label = t(fullscreen.active ? 'unidad.tour.salirPantallaCompleta' : 'unidad.tour.pantallaCompleta');
    return (
      <button
        type="button"
        onClick={() => fullscreen.onToggle(!fullscreen.active)}
        title={label}
        aria-label={label}
        className={`${size} pointer-events-auto shrink-0 rounded-xl bg-[rgba(40,40,38,0.66)] hover:bg-[rgba(40,40,38,0.85)] backdrop-blur-md text-white shadow-lg flex items-center justify-center transition-colors`}
      >
        <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          {fullscreen.active
            ? <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            : <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15" />}
        </svg>
      </button>
    );
  };

  const showMiniMap = !!miniMap && !!tourData && tourData.nodes.length > 0 && !isLoading && !error;
  // Con minimapa, la fila de nombres se reemplaza por la barra de pasos
  // (flechas + puntos por planta y ambiente), arriba también en el celular.
  const showStepper = showNodeNav && !!miniMap;
  const showChips = showNodeNav && !showStepper;
  const bottomOffset = showStepper ? 'bottom-[4.25rem]' : showChips ? 'bottom-16' : 'bottom-2.5';

  // Flechas ‹ › de la fila de ambientes, como las de la barra de pasos:
  // recorren las escenas en el orden de la fila y dan la vuelta.
  const rowNodes = tourData?.nodes ?? [];
  const rowAt = Math.max(0, rowNodes.findIndex(n => n.id === currentNodeId));
  const prevNode = rowNodes[(rowAt - 1 + rowNodes.length) % rowNodes.length];
  const nextNode = rowNodes[(rowAt + 1) % rowNodes.length];
  const arrowClass = 'shrink-0 w-8 h-8 md:w-9 md:h-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/[0.15] transition-colors';
  const chevron = (dir: 'prev' | 'next') => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'prev' ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} />
    </svg>
  );

  return (
    // container-type: el minimapa limita el alto del plano a una fracción del visor (cqh).
    <div className="relative w-full h-full [container-type:size]">
      {/* Marzipano container */}
      <div ref={containerRef} className="pano-container w-full h-full absolute inset-0" />

      {/* Floating navigation menu (only if multi-node) */}
      {/* En el celular, una sola fila abajo que se desliza de costado: en
          varios renglones arriba, con 5–6 ambientes tapaba media imagen.
          Desde md, como siempre: arriba y en los renglones que hagan falta. */}
      {/* Desde md: barra de pasos arriba al centro y pantalla completa a la
          derecha, centrada con ella (grilla de 3 columnas). En el celular: la
          barra abajo a lo ancho, y arriba el plano (izquierda) y pantalla
          completa (derecha). */}
      {showStepper ? (
        <>
        <div className="absolute z-20 bottom-2.5 inset-x-2.5 md:bottom-auto md:top-6 md:inset-x-6 flex md:grid md:grid-cols-[1fr_auto_1fr] items-stretch gap-2 pointer-events-none">
          <span aria-hidden="true" className="hidden md:block" />
          <TourStepper
            model={miniMap}
            nodes={tourData.nodes}
            currentNodeId={currentNodeId}
            onGo={goToNode}
            className="flex-1 md:flex-none min-w-0 pointer-events-auto"
          />
          {fullscreen && (
            <div className="hidden md:flex justify-end items-center">
              {renderFullscreenButton('w-11 h-11')}
            </div>
          )}
        </div>
        {fullscreen && (
          <div className="md:hidden absolute z-30 top-2.5 right-2.5 flex">
            {renderFullscreenButton('w-10 h-10')}
          </div>
        )}
        </>
      ) : fullscreen && (
        <div className="absolute z-30 top-2.5 right-2.5 md:top-6 md:right-6 flex">
          {renderFullscreenButton('w-10 h-10 md:w-11 md:h-11')}
        </div>
      )}
      {showChips && (
        <div className="absolute z-20 inset-x-0 bottom-2.5 px-2.5 flex justify-center md:inset-x-auto md:bottom-auto md:top-6 md:left-1/2 md:-translate-x-1/2 md:px-0">
          <div className="relative flex items-center gap-0.5 md:gap-1 p-1 md:p-1.5 max-w-full md:max-w-[90vw] bg-gray-900/55 md:bg-gray-900/40 backdrop-blur-md rounded-full md:rounded-2xl shadow-lg border border-white/10">
            <button type="button" onClick={() => goToNode(prevNode.id)} aria-label={t('resto.tour.minimapa.anterior', { nombre: prevNode.name })} className={arrowClass}>
              {chevron('prev')}
            </button>
            <div
              ref={nodeNavRef}
              className="min-w-0 flex gap-1 md:gap-2 overflow-x-auto md:overflow-visible md:flex-wrap md:justify-center [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {rowNodes.map(node => (
                <button
                  key={node.id}
                  data-node={node.id}
                  onClick={() => goToNode(node.id)}
                  aria-current={currentNodeId === node.id ? 'true' : undefined}
                  className={`shrink-0 whitespace-nowrap px-3.5 md:px-4 py-1.5 rounded-full md:rounded-xl text-xs font-semibold transition-all duration-300 ${
                    currentNodeId === node.id
                      ? 'bg-white text-gray-900 shadow-md md:scale-105'
                      : 'text-white/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {node.name}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => goToNode(nextNode.id)} aria-label={t('resto.tour.minimapa.siguiente', { nombre: nextNode.name })} className={arrowClass}>
              {chevron('next')}
            </button>
          </div>
        </div>
      )}

      {/* Cartel del ambiente ("texto en el visor" del editor admin) */}
      {!isLoading && !error && currentNote && (
        <div
          style={chromeStyle}
          className={`absolute left-1/2 -translate-x-1/2 z-10 max-w-[min(90vw,420px)] px-4 py-2.5 text-center text-sm transition-opacity duration-500 pointer-events-none ${
            glass ? 'tour-glass rounded-2xl font-medium' : 'rounded-xl bg-gray-900/70 backdrop-blur-sm border border-white/10 shadow-lg text-white/90'
          } ${
            chromeStyle ? '' : showStepper ? 'top-16 md:top-28' : showChips ? 'top-6 md:top-24' : 'top-6'
          } ${noteVisible ? 'opacity-100' : 'opacity-0'}`}
        >
          {currentNote}
        </div>
      )}

      {/* Loading overlay */}
      {isLoading && glass && <TourLoading />}
      {isLoading && !glass && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-gray-900/90 backdrop-blur-sm">
          <div className="relative w-12 h-12 mb-4">
            <div className="absolute inset-0 rounded-full border-2 border-white/20" />
            <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-white animate-spin" />
          </div>
          <p className="text-sm text-white/50 font-medium tracking-wide uppercase">{t('resto.tour.cargando')}</p>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-gray-900/90">
          <svg className="w-12 h-12 text-red-400 mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
          </svg>
          <p className="text-sm text-white/60">{t('resto.tour.errorVisor')}</p>
        </div>
      )}

      {/* Indicador de sol — hacia dónde salió y se pone el sol hoy, relativo a hacia dónde estás mirando ahora */}
      {!isLoading && !error && sunAzimuths && orientationDegrees != null && (
        <div data-sun style={showMiniMap ? rightStyle : leftStyle} className={`absolute z-20 flex flex-col items-center gap-1.5 ${showMiniMap ? (glass ? 'right-3 md:right-6' : 'right-2.5 md:right-6') : 'left-6'} ${chromeStyle ? '' : showNodeNav ? `${bottomOffset} md:bottom-6` : 'bottom-6'}`}>
          <div className={`relative w-16 h-16 rounded-full ${glass ? 'tour-glass' : 'bg-gray-900/50 backdrop-blur-sm border border-white/10'}`}>
            <div
              ref={sunriseMarkerRef}
              className="absolute top-1/2 left-1/2 -mt-2.5 -ml-2.5 w-5 h-5 rounded-full bg-amber-400 flex items-center justify-center text-[10px] leading-none transition-opacity"
              title={t('resto.tour.saleElSol')}
            >
              🌅
            </div>
            <div
              ref={sunsetMarkerRef}
              className="absolute top-1/2 left-1/2 -mt-2.5 -ml-2.5 w-5 h-5 rounded-full bg-orange-600 flex items-center justify-center text-[10px] leading-none transition-opacity"
              title={t('resto.tour.sePoneElSol')}
            >
              🌇
            </div>
            <div className={`absolute top-1/2 left-1/2 -mt-0.5 -ml-0.5 w-1 h-1 rounded-full ${glass ? 'bg-[var(--tour-fg)] opacity-60' : 'bg-white/70'}`} />
          </div>
          <span className={`text-[10px] font-medium tracking-wide uppercase ${glass ? 'text-white/90 [text-shadow:0_1px_3px_rgba(0,0,0,.6)]' : 'text-white/50'}`}>{t('resto.tour.sol')}</span>
        </div>
      )}

      {/* Plano de ubicación chico, abajo a la izquierda (en el celular, arriba
          a la izquierda —abajo va la barra de pasos— y arrancando minimizado). */}
      {showMiniMap && (
        <TourMiniMap
          model={miniMap}
          currentNodeId={currentNodeId}
          onGo={goToNode}
          subscribeYaw={subscribeYaw}
          variant={miniMapVariant}
          style={leftStyle}
          className={`absolute ${miniMapVariant === 'glass' ? 'left-3 md:left-6' : 'left-2.5 md:left-6'} ${chromeStyle ? '' : `${showStepper ? 'top-2.5 md:top-auto' : bottomOffset} md:bottom-6`}`}
        />
      )}

      {/* Sin botones de zoom ni cartel de ayuda: se acerca con la rueda o
          pellizcando, y se recorre arrastrando. */}
    </div>
  );
}

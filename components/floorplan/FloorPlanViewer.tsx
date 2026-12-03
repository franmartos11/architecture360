'use client';

import { useState, useCallback, useEffect, useMemo, useRef, startTransition } from 'react';
import Image, { getImageProps } from 'next/image';
import { m as motion, AnimatePresence, useReducedMotion, type Variants } from 'framer-motion';
import { TransitionLink, useTransitionRouter } from '@/components/ui/TransitionUtils';
import { useProjectBasePath } from '@/lib/project-base-path-context';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { PLAN_WHEEL } from '@/lib/plan-zoom';
import type { Building, Unit, Floor, Amenity, PointOfInterest, BimModel } from '@/types';
import type { ProjectTypeConfig } from '@/lib/project-types';
import BimUnifiedViewer from '@/components/bim/BimUnifiedViewer';
import { getStatusColor, getStatusLabel, formatPrice, unitCategory, unitIsDwelling as unitIsDwellingCat, getUnitsByBuildingAndFloor, CATEGORY_COLOR, orientationLabel } from '@/lib/units';
import { floorKindLabel } from '@/lib/floorKinds';
import { useLocale, useT } from '@/lib/i18n/client';
import type { T } from '@/lib/i18n/t';
import { parkingSpotsOnFloor, spotLabel, amenitiesPlacedIn, amenitiesWhereLabel, mainAmenityFloor, floorName } from '@/lib/floor-explorer';
import { ELEVATOR_EASE, floorDirection, floorSteps, floorTransitionMs, type FloorDirection } from '@/lib/floor-transition';
import { UnitSheet, WIDE_QUERY } from './UnitSheet';
import Segmented from '@/components/ui/Segmented';
import Popover from '@/components/ui/Popover';
import { stagger } from '@/lib/motion';
import { MobileSelectionCard, MobileUnitDetail, type MobileActions, type MobileSelectionSummary } from './MobileUnitPanels';
import { AmenityPanel, SpotPanel, IncludesBlock, NextAvailableCard, AmenityMarkerIcon, AMENITY_COLOR, AMENITY_TEXT } from './FloorPlanPanels';
import LeadCaptureModal from '@/components/ui/LeadCaptureModal';
import { shimmerDataUrl } from '@/lib/imagePlaceholder';
import { useContactModal } from '@/hooks/useContactModal';
import { useShareLink } from '@/hooks/useShareLink';
import { useUnitViewTracking } from '@/hooks/useUnitViewTracking';

interface BuildingTab {
  id: string;
  name: string;
}

// ── Cambio de piso ───────────────────────────────────────────────
// Mismo sizes en el <Image> del plano y en su precarga: si difieren, el
// navegador elige otra variante del srcSet y vuelve a descargar.
const PLAN_SIZES = '(max-width: 768px) 100vw, 1400px';
// Padding del área del plano — lo comparten el área (que se mide) y cada
// capa de piso (que es absolute y no lo hereda).
const PLAN_PADDING = 'p-0 wide:p-8 wide:pt-16';
// Relación de aspecto de cada plano ya medido, por URL. Vive mientras dure
// la visita: cambiar de edificio es cambiar de página y el visor se vuelve
// a montar, pero no hace falta volver a medir.
const planRatioCache = new Map<string, number>();

// Estado escrito (mobile): los colores de estado son para puntos y pines;
// como texto chico sobre blanco no llegan al contraste mínimo.
const STATUS_INK: Record<string, string> = { available: '#2E7D4F', reserved: '#A16207', sold: '#B91C1C' };
// Leyenda del piso en mobile: "3 libres · 1 reservada".
const STATUS_LEGEND_KEY = { available: 'plano.leyenda.libre', reserved: 'plano.leyenda.reservada', sold: 'plano.leyenda.vendida' } as const;
const CATEGORY_LEGEND_KEY = { comercial: 'plano.leyenda.comerciales', cochera: 'plano.leyenda.cocheras' } as const;

// next/image: el modo de placeholder no es texto visible.
const BLUR = 'blur' as const;

const pisoLabel = (n: number, t: T) => (n === 0 ? t('plano.piso.plantaBaja') : t('plano.piso.n', { n }));
const pisoCorto = (n: number, t: T) =>
  n === 0 ? t('plano.piso.cortoPB') : n < 0 ? t('plano.piso.cortoSS', { n: -n }) : String(n);

/** Dirección y duración del viaje entre pisos. */
interface FloorTrip { dir: FloorDirection; ms: number }

// Profundidad: el plano es una vista desde arriba, así que subir acerca el
// piso nuevo a la cámara (llega más grande y se asienta) y el que dejás se
// aleja (se achica); bajar, al revés. No se desliza: deslizar en una vista
// cenital se lee como moverse al norte o al sur. Comparado con otras tres
// variantes en app/prototipos/cambio-de-piso.
// La duración viaja en `custom` y no en `transition`: la capa que sale
// conserva las props de su último render y saldría con la duración del
// viaje anterior (0 ms en el primer cambio — desaparecía de golpe).
function floorLayerVariants(reduced: boolean): Variants {
  const t = (c: FloorTrip) => ({ duration: c.ms / 1000, ease: ELEVATOR_EASE });
  if (reduced) {
    return {
      enter: { opacity: 0 },
      center: (c: FloorTrip) => ({ opacity: 1, transition: t(c) }),
      exit: (c: FloorTrip) => ({ opacity: 0, transition: t(c) }),
    };
  }
  return {
    enter: (c: FloorTrip) => ({ scale: c.dir >= 0 ? 1.12 : 0.88, opacity: 0 }),
    center: (c: FloorTrip) => ({ scale: 1, opacity: 1, transition: t(c) }),
    exit: (c: FloorTrip) => ({ scale: c.dir >= 0 ? 0.88 : 1.12, opacity: 0, transition: t(c) }),
  };
}

// ── Botones del panel: un solo sistema ───────────────────────────
// Primario: relleno con el acento "fuerte" del tema (texto claro, ≥4.5:1,
// ver strongAccent en resolve-theme). Secundario: borde. Los dos de 40 px.
// Terciario: link con flecha (ver el panel de la unidad).
const PRIMARY_BTN = 'h-10 flex items-center justify-center gap-1.5 rounded-[9px] bg-[var(--theme-accent-strong)] text-[var(--theme-text-on-accent-strong)] font-semibold text-[13px] transition-[filter] hover:brightness-110';
const SECONDARY_BTN = 'h-10 flex items-center justify-center gap-1.5 rounded-[9px] border border-[#CFC7BC] bg-white text-[#2B2A28] font-medium text-[13px] transition-colors hover:bg-gray-50';

type LayerKey = 'siluetas' | 'etiquetas' | 'fotos';
type LayerOption = readonly [LayerKey, string, boolean];

interface LayersToggleProps {
  options: readonly LayerOption[];
  layers: Record<LayerKey, boolean>;
  onToggleLayer: (key: LayerKey) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Botón "capas" (siluetas/etiquetas/fotos) — colapsado por defecto, se
 *  despliega hacia abajo desde la esquina donde vive. El clic afuera, Escape
 *  y el foco los maneja Popover. */
function LayersToggle({ options, layers, onToggleLayer, open, onOpenChange }: LayersToggleProps) {
  const t = useT();
  return (
    <div className="relative h-full border-l border-gray-200">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t('plano.capas')}
        className="w-11 h-full flex items-center justify-center rounded-r-full text-gray-700 hover:text-gray-900 transition-colors"
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3l9 5-9 5-9-5 9-5z" />
          <path d="M3 13l9 5 9-5" />
        </svg>
      </button>
      <Popover open={open} onClose={() => onOpenChange(false)} role="dialog" ariaLabel={t('plano.capas')} className="!mt-2 z-20 !bg-white/95 border-gray-200/60 !p-2 w-max">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.12em] text-gray-500 px-1.5 pt-0.5 pb-1.5">{t('plano.capasTitulo')}</p>
          <div className="flex flex-col gap-0.5">
            {options.map(([key, label]) => (
              <button
                key={key}
                onClick={() => onToggleLayer(key)}
                className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-gray-50 transition-colors text-left"
                role="switch"
                aria-checked={layers[key]}
              >
                <span
                  className="w-3.5 h-3.5 rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors"
                  style={{ background: layers[key] ? '#047857' : '#fff', borderColor: layers[key] ? '#047857' : 'rgba(27,30,28,.22)' }}
                >
                  {layers[key] && (
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={3.6} strokeLinecap="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
                  )}
                </span>
                <span className="text-[11px] font-medium text-gray-700 whitespace-nowrap">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </Popover>
    </div>
  );
}

interface FloorPlanViewerProps {
  building: Building;
  units: Unit[];
  projectSlug: string;
  amenities?: Amenity[];
  pointsOfInterest?: PointOfInterest[];
  initialFloor?: number;
  typeConfig: ProjectTypeConfig;
  /** Todos los edificios del proyecto (incluye el actual) — para el
   *  selector de torre. Con uno solo, no se muestra ningún tab. */
  buildings?: BuildingTab[];
  bimModels?: BimModel[];
}

export default function FloorPlanViewer({
  building,
  units: allUnits,
  projectSlug,
  amenities = [],
  pointsOfInterest = [],
  initialFloor = 1,
  typeConfig,
  buildings = [],
  bimModels = [],
}: FloorPlanViewerProps) {
  const { showPrice, showStatus, showLeads, unitIsLand, hasFloorStep } = typeConfig;
  const t = useT();
  const { locale } = useLocale();
  const router = useTransitionRouter();
  const basePath = useProjectBasePath();
  // activeFloor es el piso que se MUESTRA; requestedFloor, el que se pidió.
  // Se separan para que el plano viejo quede en pantalla hasta que el nuevo
  // esté decodificado (nunca un hueco en blanco) — ver el ajuste de abajo.
  // El piso de la URL manda sobre el de la página: al volver con "atrás",
  // Next puede restaurar la página con el ?piso= con que se entró, pero la
  // URL ya tiene el último piso visto (ver el replaceState de más abajo).
  // Se renderiza también en el servidor (la planta y las unidades salen en el
  // HTML inicial, para buscadores y para no esperar el bundle): ahí no hay
  // `window`, y el servidor ya recibió el ?piso= de la request como initialFloor.
  const [startFloor] = useState(() => {
    if (typeof window === 'undefined') return initialFloor;
    const q = Number(new URLSearchParams(window.location.search).get('piso'));
    return building.floors.some(f => f.number === q) && window.location.search.includes('piso=') ? q : initialFloor;
  });
  const [activeFloor, setActiveFloor] = useState(startFloor);
  const [requestedFloor, setRequestedFloor] = useState(startFloor);
  const reducedMotion = !!useReducedMotion();
  const [trip, setTrip] = useState<FloorTrip>({ dir: 0, ms: 0 });
  // Capas del plano que el visitante puede prender/apagar. Para un loteo las
  // siluetas arrancan visibles (así se ven los límites de cada lote); en un
  // edificio no, para no cambiar el plano de siempre.
  const [layers, setLayers] = useState({ siluetas: unitIsLand, etiquetas: true, fotos: false });
  const [layersOpen, setLayersOpen] = useState(false);
  // Arranca ya con la primera unidad del piso (lo mismo que hace el efecto de
  // "al llegar a un piso", más abajo, pero desde el primer cuadro): en mobile
  // la tarjeta de abajo aparecía un momento después, achicaba el área del
  // plano y el plano saltaba a otro encuadre.
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(
    () => getUnitsByBuildingAndFloor(allUnits, building.id, startFloor)[0] ?? null,
  );
  // Abrir una unidad en el plano cuenta como verla, igual que entrar a su ficha.
  useUnitViewTracking(selectedUnit?.dbId);
  // Lo que no es una unidad: una amenity ubicada en el plano o una cochera
  // del piso de cocheras. Excluyente con selectedUnit.
  const [selOther, setSelOther] = useState<{ kind: 'amenity' | 'spot'; id: string } | null>(null);
  const [hoveredUnit, setHoveredUnit] = useState<string | null>(null);
  // Hoja inferior con la ficha (solo mobile) — ver UnitSheet más abajo.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [showBim, setShowBim] = useState(false);
  // Mobile: "Pisos" muestra los pisos como una lista tocable en la misma
  // pantalla (es el único selector de piso en mobile); "Plantas", el plano.
  const [mobileView, setMobileView] = useState<'pisos' | 'plantas'>('plantas');
  // Escape sale del modelo BIM, además del botón "Volver al plano".
  useEffect(() => {
    if (!showBim) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowBim(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showBim]);
  // En mobile no hay 3D (ni botón para salir de él): si la pantalla se
  // angosta con el modelo abierto, vuelve al plano.
  useEffect(() => {
    if (!showBim) return;
    const mql = window.matchMedia(WIDE_QUERY);
    const onChange = () => { if (!mql.matches) setShowBim(false); };
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [showBim]);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  // Tamaño real (en px) al que dibujamos el plano — se calcula a mano en
  // vez de dejar que el ancho llene el contenedor y la altura "siga"
  // (w-full h-auto): un plano cuadrado/vertical en una pantalla ancha
  // terminaba más alto que el área visible y se recortaba, dando la
  // sensación de "zoom" al entrar. Acá medimos el área disponible real
  // (planAreaRef) y la relación de aspecto real de la imagen (medida al
  // cargarla, no asumida) y elegimos el mayor rectángulo que entre
  // completo en ambos ejes — así el plano siempre se ve entero, y como el
  // contenedor termina con la MISMA forma que la imagen (sin franjas
  // vacías), los overlays en % (zonas de hover, pines) quedan alineados.
  const planAreaRef = useRef<HTMLDivElement>(null);
  // Relación de aspecto de cada plano, medida al precargarlo (0 = no se
  // pudo medir: se usa el ancho completo). Que exista = el plano está
  // descargado y decodificado, listo para mostrarse sin espera.
  // Arranca con lo ya medido en esta visita (planRatioCache): al volver a un
  // edificio el plano entra sin esperar la medición.
  const [planRatios, setPlanRatiosState] = useState<Record<string, number>>(() =>
    Object.fromEntries(building.floors.flatMap(f => (f.planImage && planRatioCache.has(f.planImage) ? [[f.planImage, planRatioCache.get(f.planImage)!]] : []))),
  );
  const setPlanRatios = useCallback((update: (prev: Record<string, number>) => Record<string, number>) => {
    setPlanRatiosState(prev => {
      const next = update(prev);
      for (const [src, r] of Object.entries(next)) planRatioCache.set(src, r);
      return next;
    });
  }, []);
  const [planArea, setPlanArea] = useState<{ w: number; h: number; narrow: boolean } | null>(null);

  // Precarga de todos los planos del edificio, con el mismo srcSet/sizes que
  // el <Image> del plano: el cambio de piso no espera ninguna descarga.
  useEffect(() => {
    let alive = true;
    for (const f of building.floors) {
      if (!f.planImage) continue;
      const src = f.planImage;
      const p = getImageProps({ src, alt: '', fill: true, sizes: PLAN_SIZES, unoptimized: src.endsWith('.svg') }).props;
      const img = new window.Image();
      if (p.sizes) img.sizes = p.sizes;
      if (p.srcSet) img.srcset = p.srcSet;
      img.src = p.src;
      img.decode()
        .then(() => img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0, () => 0)
        .then(ratio => { if (alive) setPlanRatios(prev => (src in prev ? prev : { ...prev, [src]: ratio })); });
    }
    return () => { alive = false; };
  }, [building.floors, setPlanRatios]);

  // Área disponible para el plano (sin el padding), para calcular el ajuste
  // en el render — así cada piso entra con su tamaño desde el primer cuadro.
  useEffect(() => {
    const el = planAreaRef.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const w = Math.min(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), 1400);
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const narrow = !window.matchMedia(WIDE_QUERY).matches;
      if (w > 0 && h > 0) setPlanArea(prev => (prev && prev.w === w && prev.h === h && prev.narrow === narrow ? prev : { w, h, narrow }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const contactModal = useContactModal();
  // Sin bot de WhatsApp conectado al proyecto no se ofrece WhatsApp.
  const shareLink = useShareLink();

  const handleShare = async () => {
    if (!selectedUnit) return;
    const url = `${window.location.origin}${basePath}/edificio/${building.id}/unidad/${selectedUnit.id}`;
    const modelSuffix = !unitIsLand && selectedUnit.modelName ? ` (${selectedUnit.modelName})` : '';
    await shareLink(
      url,
      t('plano.compartir.titulo', { nombre: selectedUnit.name, proyecto: projectSlug }),
      t('plano.compartir.texto', { nombre: `${selectedUnit.name}${modelSuffix}` }),
    );
  };

  const floor: Floor | undefined = building.floors.find(f => f.number === activeFloor);

  // El piso pedido se muestra recién cuando su plano está listo; hasta
  // entonces queda el anterior. Al pasar, se calcula el viaje (dirección y
  // duración) y se cierra el BIM. Ajuste de estado durante el render, no en
  // un efecto — ver react-hooks/set-state-in-effect.
  const requested = building.floors.find(f => f.number === requestedFloor);
  if (requestedFloor !== activeFloor && (!requested?.planImage || requested.planImage in planRatios)) {
    const order = building.floors.map(f => f.number).sort((a, b) => a - b);
    setActiveFloor(requestedFloor);
    setTrip({
      dir: floorDirection(activeFloor, requestedFloor),
      ms: floorTransitionMs(floorSteps(order, activeFloor, requestedFloor), reducedMotion),
    });
    if (showBim) setShowBim(false);
  }
  const waitingPlan = requestedFloor !== activeFloor;

  // El mayor rectángulo con la forma del plano que entra completo en el área.
  const planRatio = floor?.planImage ? planRatios[floor.planImage] : undefined;
  // Listo para dibujarse en su tamaño final (0 = no se pudo medir: va igual).
  const planReady = !!floor?.planImage && !!planArea && floor.planImage in planRatios;
  let planFitSize: { w: number; h: number } | null = null;
  if (planRatio && planArea) {
    let w = planArea.w;
    let h = w / planRatio;
    if (h > planArea.h) {
      h = planArea.h;
      w = h * planRatio;
    }
    // Mobile: el plano llena todo el recuadro — entero quedaba chico entre
    // dos franjas vacías (sobre todo los apaisados). Se encuadra en las
    // unidades (ver planStart) y lo recortado se ve arrastrando.
    const cover = Math.max(planArea.w / w, planArea.h / h);
    if (planArea.narrow) {
      w *= cover;
      h *= cover;
    }
    planFitSize = { w, h };
  }

  const unitsOnFloor = useMemo(
    () => getUnitsByBuildingAndFloor(allUnits, building.id, activeFloor),
    [allUnits, building.id, activeFloor]
  );
  // Piso de uso especial (cocheras, amenities…) SIN unidades propias: se
  // muestra la tarjeta "no tiene unidades a la venta". Si tiene unidades
  // (ej. cocheras que se venden por separado, categoría `cochera`), se
  // navega como cualquier piso.
  const isSpecialFloor = !!floor?.floorKind && floor.floorKind !== 'units' && unitsOnFloor.length === 0;

  const activeBimModel = useMemo(() => {
    if (!floor?.id) return undefined;
    return bimModels.find(m => m.floorIds.includes(floor.id)) ??
           bimModels.find(m => m.floorIds.length === 0 && m.unitIds.length === 0);
  }, [bimModels, floor]);

  // Unidades que tienen la forma real delimitada (polígono) sobre el plano,
  // para marcar la sección en gris al pasar el mouse.
  const polygonUnits = useMemo(
    () => unitsOnFloor.filter(u => u.polygon && u.polygon.length > 0),
    [unitsOnFloor]
  );

  // Marcas de mobile: color (el del punto cargado en el admin, si no por
  // estado) y dónde va el número — donde el admin puso la etiqueta; si no,
  // el centro de la silueta.
  const unitMarkColor = (u: Unit) => {
    const custom = floor?.unitDots.find(d => d.unitId === u.id)?.color;
    if (custom) return custom;
    const cat = CATEGORY_COLOR[unitCategory(u)];
    if (cat && (!showStatus || u.status === 'available')) return cat;
    return showStatus ? getStatusColor(u.status) : NEUTRAL_DOT_COLOR;
  };
  const unitMarkPoint = (u: Unit): { x: number; y: number } | null => {
    const dot = floor?.unitDots.find(d => d.unitId === u.id);
    if (dot) return dot;
    const poly = u.polygon;
    if (!poly?.length) return null;
    return { x: poly.reduce((a, p) => a + p.x, 0) / poly.length, y: poly.reduce((a, p) => a + p.y, 0) / poly.length };
  };

  // Mobile: con el plano llenando el recuadro, arranca encuadrado en la
  // zona de las unidades (no en el centro de la imagen, que en un plano
  // apaisado puede ser la calle), sin dejar bordes vacíos.
  let planStart: { x: number; y: number } | null = null;
  if (planArea?.narrow && planFitSize && floor) {
    const pts = [
      ...polygonUnits.flatMap(u => u.polygon!),
      ...floor.unitDots.filter(d => unitsOnFloor.some(u => u.id === d.unitId)),
    ];
    if (pts.length > 0) {
      const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
      const fx = (Math.min(...xs) + Math.max(...xs)) / 200;
      const fy = (Math.min(...ys) + Math.max(...ys)) / 200;
      const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
      planStart = {
        x: clamp(planArea.w / 2 - fx * planFitSize.w, planArea.w - planFitSize.w, 0),
        y: clamp(planArea.h / 2 - fy * planFitSize.h, planArea.h - planFitSize.h, 0),
      };
    }
  }

  const floorAmenities = useMemo(
    () => (floor ? amenities.filter(a => a.floorId === floor.id && a.pin) : []),
    [amenities, floor]
  );
  const placedAmenities = useMemo(() => amenitiesPlacedIn(amenities, building.floors), [amenities, building.floors]);
  const buildingAmenityCount = useMemo(
    () => amenities.filter(a => !a.buildingId || a.buildingId === building.id).length,
    [amenities, building.id]
  );
  const floorSpots = useMemo(() => (floor ? parkingSpotsOnFloor(allUnits, floor.id, locale) : []), [allUnits, floor, locale]);
  const selectedAmenity = selOther?.kind === 'amenity' ? floorAmenities.find(a => a.id === selOther.id) ?? null : null;
  const selectedSpot = selOther?.kind === 'spot' ? floorSpots.find(s => s.key === selOther.id) ?? null : null;

  // Unidades de todo el edificio (todas las plantas) — para "disponibles"
  // totales y "siguiente disponible".
  const buildingUnits = useMemo(() => allUnits.filter(u => u.buildingId === building.id), [allUnits, building.id]);
  const availableInBuilding = useMemo(() => buildingUnits.filter(u => u.status === 'available'), [buildingUnits]);

  const passesFilter = useCallback(
    (u: Unit) => !onlyAvailable || u.status === 'available',
    [onlyAvailable]
  );

  const nextAvailableUnit = useMemo(() => {
    if (!showStatus) return null;
    const candidates = availableInBuilding.filter(u => u.id !== selectedUnit?.id);
    if (candidates.length === 0) return null;
    const referenceFloor = selectedUnit?.floor ?? activeFloor;
    return [...candidates].sort((a, b) => Math.abs(a.floor - referenceFloor) - Math.abs(b.floor - referenceFloor))[0];
  }, [showStatus, availableInBuilding, selectedUnit, activeFloor]);

  // Al llegar a un piso sin nada elegido: la primera unidad; si el piso no
  // tiene unidades, su primera amenity; si es de cocheras, la primera
  // cochera cuya unidad sigue disponible.
  const hasSelectionOnFloor = (!!selectedUnit && selectedUnit.floor === activeFloor) || !!selectedAmenity || !!selectedSpot;
  useEffect(() => {
    if (hasSelectionOnFloor) return;
    startTransition(() => {
      if (unitsOnFloor.length > 0) {
        setSelectedUnit(unitsOnFloor[0]);
        setSelOther(null);
      } else if (floorAmenities.length > 0) {
        setSelectedUnit(null);
        setSelOther({ kind: 'amenity', id: floorAmenities[0].id });
      } else if (floorSpots.length > 0) {
        setSelectedUnit(null);
        setSelOther({ kind: 'spot', id: (floorSpots.find(sp => sp.unit.status === 'available') ?? floorSpots[0]).key });
      }
    });
  }, [hasSelectionOnFloor, unitsOnFloor, floorAmenities, floorSpots]);

  // En pantallas angostas lo elegido se resume en una tarjeta fija abajo
  // (MobileSelectionCard) y el detalle sube como hoja (UnitSheet) al
  // tocarla. Antes la ficha quedaba debajo de todo y la página intentaba
  // bajar hasta ella — y el navegador descartaba ese scroll (la capa de
  // zoom del plano se queda con el gesto).
  // Si la pantalla pasa a escritorio (rotar una tablet), la ficha vuelve al
  // panel lateral: la hoja se cierra y suelta el scroll.
  useEffect(() => {
    if (!sheetOpen) return;
    const mql = window.matchMedia(WIDE_QUERY);
    const onChange = () => { if (mql.matches) setSheetOpen(false); };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [sheetOpen]);

  const handleSelectUnit = useCallback((unit: Unit) => {
    setSelectedUnit(unit);
    setSelOther(null);
  }, []);

  // El piso que se ve queda en la URL (?piso=N): al volver con "atrás"
  // desde la lista o una ficha, se vuelve a ese piso y no al de entrada.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('piso') === String(activeFloor)) return;
    url.searchParams.set('piso', String(activeFloor));
    window.history.replaceState(window.history.state, '', url);
  }, [activeFloor]);

  const goToFloor = useCallback((num: number) => {
    setRequestedFloor(num);
    setSelectedUnit(null);
    setSelOther(null);
  }, []);

  // Elegir una amenity o cochera, cambiando de piso si hace falta.
  const selectOther = useCallback((kind: 'amenity' | 'spot', id: string, floorNumber: number) => {
    setRequestedFloor(floorNumber);
    setSelectedUnit(null);
    setSelOther({ kind, id });
  }, []);

  const floorNumberById = useCallback((floorId?: string) => building.floors.find(f => f.id === floorId)?.number, [building.floors]);

  const handleSelectAmenity = useCallback((a: Amenity) => {
    const n = floorNumberById(a.floorId);
    if (n !== undefined) selectOther('amenity', a.id, n);
  }, [floorNumberById, selectOther]);

  const handleGoUnitSpot = useCallback((unit: Unit, index: number) => {
    const n = floorNumberById(unit.parkingSpots?.[index]?.floorId);
    if (n !== undefined) selectOther('spot', `${unit.id}#${index}`, n);
  }, [floorNumberById, selectOther]);

  const handleGoNextAvailable = useCallback(() => {
    if (!nextAvailableUnit) return;
    setRequestedFloor(nextAvailableUnit.floor);
    handleSelectUnit(nextAvailableUnit);
  }, [nextAvailableUnit, handleSelectUnit]);

  const handleEnterUnit = useCallback(() => {
    if (!selectedUnit) return;
    router.push(`${basePath}/edificio/${building.id}/unidad/${selectedUnit.id}`);
  }, [selectedUnit, basePath, building.id, router]);

  // Entra a la unidad directo en el tab de Amenities/Ubicación — misma
  // experiencia inmersiva que ya tiene el visor de la unidad, en vez de
  // un popup aparte acá.
  const handleEnterUnitTab = useCallback((tab: 'amenities' | 'ubicacion') => {
    if (!selectedUnit) return;
    router.push(`${basePath}/edificio/${building.id}/unidad/${selectedUnit.id}?tab=${tab}`);
  }, [selectedUnit, basePath, building.id, router]);

  // Cambiar de edificio es cambiar de página. La pastilla se mueve al tocar
  // (sin esperar a la página nueva) y el selector queda quieto durante la
  // transición: html[data-building-switch] le da su propio
  // view-transition-name (ver globals.css), así no sube con la página.
  const [pendingBuilding, setPendingBuilding] = useState<string | null>(null);
  const shownBuilding = pendingBuilding ?? building.id;
  const handleSwitchBuilding = useCallback((id: string) => {
    if (id === building.id) return;
    setPendingBuilding(id);
    const root = document.documentElement;
    root.setAttribute('data-building-switch', '');
    // Por si la navegación no llega (error, offline): no dejar la marca puesta.
    window.setTimeout(() => root.removeAttribute('data-building-switch'), 4000);
    router.push(`${basePath}/edificio/${id}`);
  }, [building.id, basePath, router]);
  // Ya en la página nueva: se saca la marca cuando terminó la transición,
  // para que las navegaciones a otras páginas animen el selector como siempre.
  useEffect(() => {
    const root = document.documentElement;
    if (!root.hasAttribute('data-building-switch')) return;
    const id = window.setTimeout(() => root.removeAttribute('data-building-switch'), 600);
    return () => window.clearTimeout(id);
  }, []);
  // Los otros edificios quedan precargados: el cambio no espera al servidor.
  useEffect(() => {
    for (const b of buildings) if (b.id !== building.id) router.prefetch(`${basePath}/edificio/${b.id}`);
  }, [buildings, building.id, basePath, router]);

  const floorNumbers = building.floors
    .map(f => f.number)
    .sort((a, b) => b - a); // descending (top = highest)

  const mainAmenityFloorNumber = mainAmenityFloor(placedAmenities, building.floors)?.number;
  const nextAvailableLabel = nextAvailableUnit
    ? `${nextAvailableUnit.name} · ${t('plano.piso.n', { n: nextAvailableUnit.floor })} · ${nextAvailableUnit.totalArea} m²${showPrice && nextAvailableUnit.price ? ` · ${formatPrice(nextAvailableUnit.price, nextAvailableUnit.currency, locale)}` : ''}`
    : null;

  const parkingLegend = [
    { label: t('plano.leyenda.conUnidadDisponible'), color: getStatusColor('available'), n: floorSpots.filter(sp => sp.unit.status === 'available').length },
    { label: t('plano.leyenda.reservadas'), color: getStatusColor('reserved'), n: floorSpots.filter(sp => sp.unit.status === 'reserved').length },
    { label: t('plano.leyenda.vendidas'), color: getStatusColor('sold'), n: floorSpots.filter(sp => sp.unit.status === 'sold').length },
  ];
  const floorSummary = unitsOnFloor.length > 0
    ? [
        showStatus
          ? t('plano.disponiblesDe', { n: unitsOnFloor.filter(u => u.status === 'available').length, total: unitsOnFloor.length })
          : t('plano.nUnidades', { n: unitsOnFloor.length }),
        floorAmenities.length ? t('plano.resumen.incluye', { nombres: floorAmenities.map(a => a.name.toLowerCase()).join(', ') }) : '',
      ].filter(Boolean).join(' · ')
    : floorAmenities.length > 0
      ? t('plano.resumen.espaciosComunes', { count: floorAmenities.length })
      : t('plano.resumen.cocherasAsignadas', { count: floorSpots.length });

  const priceCaption = selectedUnit?.status === 'available' ? t('plano.precio') : t('plano.precioLista');
  const pricePerM2 = selectedUnit?.price && selectedUnit.totalArea > 0
    ? formatPrice(Math.round(selectedUnit.price / selectedUnit.totalArea), selectedUnit.currency, locale)
    : null;

  // Capas disponibles para el plano activo — solo se ofrece prender/apagar
  // lo que efectivamente existe en esta planta.
  const layerOptions = (floor && floor.planImage
    ? ([
        ['siluetas', unitIsLand ? t('plano.capa.limitesLotes') : t('plano.capa.siluetas'), polygonUnits.length > 0 || floorAmenities.some(a => a.polygon)],
        ['etiquetas', t('plano.capa.etiquetas'), floor.unitDots.length > 0 || floorAmenities.length > 0 || floorSpots.length > 0],
        ['fotos', t('plano.capa.fotos'), polygonUnits.some(u => u.interiorImageUrl) || floorAmenities.some(a => a.images[0])],
      ] as const)
    : []
  ).filter(([, , available]) => available);

  const selectionTitle = selectedUnit
    ? (unitIsLand ? t('plano.lote', { nombre: selectedUnit.name }) : t('plano.unidad', { nombre: selectedUnit.name }))
    : selectedAmenity ? selectedAmenity.name
    : selectedSpot ? spotLabel(selectedSpot, locale) : null;

  // ── Mobile: tarjeta fija y detalle ──────────────────────────────
  const floorLabel = floor ? floorName(floor, locale) : t('plano.piso.n', { n: activeFloor });
  const unitTypeLabel = (u: Unit) =>
    unitIsLand ? '' : u.modelName || (u.bedrooms === 0 ? t('plano.monoambiente') : t('plano.dormPunto', { n: u.bedrooms }));
  const statusInk = (status: string) => STATUS_INK[status] ?? getStatusColor(status);
  const mobileSummary: MobileSelectionSummary | null = selectedUnit
    ? {
        title: selectionTitle!,
        subtitle: [unitTypeLabel(selectedUnit), `${selectedUnit.totalArea} m²`].filter(Boolean).join(' · '),
        price: showPrice && selectedUnit.price ? formatPrice(selectedUnit.price, selectedUnit.currency, locale) : undefined,
        priceNote: showPrice && pricePerM2 ? `${pricePerM2}/m²` : undefined,
        facts: [
          !unitIsLand && unitIsDwellingCat(selectedUnit) && selectedUnit.bedrooms > 0 ? t('plano.dormPunto', { n: selectedUnit.bedrooms }) : null,
          !unitIsLand && unitIsDwellingCat(selectedUnit) && selectedUnit.bathrooms > 0 ? t('plano.banos', { count: selectedUnit.bathrooms }) : null,
          !unitIsLand && selectedUnit.balconyArea > 0 ? t('plano.balconM2', { m2: selectedUnit.balconyArea }) : null,
          orientationLabel(selectedUnit.orientation, locale) ? t('plano.orientCorta', { o: orientationLabel(selectedUnit.orientation, locale) }) : null,
          !unitIsLand && (selectedUnit.garageSpaces ?? 0) > 0 ? t('plano.cocheras', { count: selectedUnit.garageSpaces ?? 0 }) : null,
        ].filter((x): x is string => !!x).slice(0, 3),
        statusLabel: showStatus ? getStatusLabel(selectedUnit.status, locale) : undefined,
        statusColor: showStatus ? statusInk(selectedUnit.status) : undefined,
        image: selectedUnit.interiorImageUrl || selectedUnit.galleryImages?.[0],
      }
    : selectedAmenity
      ? { title: selectedAmenity.name, subtitle: t('plano.amenityUsoComunEn', { piso: floorLabel }), image: selectedAmenity.images[0] }
      : selectedSpot
        ? {
            title: spotLabel(selectedSpot, locale),
            subtitle: t('plano.cocheraDeUnidad', { nombre: selectedSpot.unit.name, piso: floorLabel }),
            statusLabel: showStatus ? getStatusLabel(selectedSpot.unit.status, locale) : undefined,
            statusColor: showStatus ? statusInk(selectedSpot.unit.status) : undefined,
          }
        : null;
  const isSold = selectedUnit?.status === 'sold';
  // Con formulario de contacto: "Consultar" es la acción principal y "Ver
  // ficha" (entrar a la página de la unidad) la secundaria. Sin él, entrar
  // es la única.
  const mobileActions: MobileActions = selectedUnit
    ? {
        secondary: showLeads ? { label: t('plano.verUnidad'), onClick: handleEnterUnit } : undefined,
        primary: !showLeads
          ? { label: isSold ? t('plano.verLaUnidad') : t('plano.ingresarUnidad'), icon: 'arrow', onClick: handleEnterUnit }
          : isSold && nextAvailableUnit
            ? { label: t('plano.verSimilares'), onClick: () => { setSheetOpen(false); handleGoNextAvailable(); } }
            : { label: t('plano.consultar'), onClick: () => contactModal.open(undefined, { unit: selectedUnit }) },
      }
    : selectedSpot
      ? {
          primary: {
            label: t('plano.verUnidadN', { nombre: selectedSpot.unit.name }),
            icon: 'arrow',
            onClick: () => { setRequestedFloor(selectedSpot.unit.floor); handleSelectUnit(selectedSpot.unit); },
          },
        }
      : {};
  const mobileSpecs = selectedUnit
    ? ([
        { label: t('plano.spec.superficie'), value: `${selectedUnit.totalArea} m²` },
        !unitIsLand && selectedUnit.modelName ? { label: t('plano.spec.tipologia'), value: selectedUnit.modelName } : null,
        !unitIsLand ? { label: t('plano.spec.dormitorios'), value: selectedUnit.bedrooms === 0 ? t('plano.monoambiente') : String(selectedUnit.bedrooms) } : null,
        !unitIsLand ? { label: t('plano.spec.banos'), value: String(selectedUnit.bathrooms) } : null,
        orientationLabel(selectedUnit.orientation, locale) ? { label: t('plano.spec.orientacion'), value: orientationLabel(selectedUnit.orientation, locale) } : null,
        showPrice && pricePerM2 ? { label: t('plano.spec.precioM2'), value: pricePerM2 } : null,
      ].filter(Boolean) as { label: string; value: string }[])
    : [];
  const selectedSold = selectedUnit?.status === 'sold';
  const verPisos = hasFloorStep && mobileView === 'pisos';
  const pisoDeCocheras = floor?.floorKind === 'parking';
  const pisoDeAmenities = floor?.floorKind === 'amenity';
  const sufijoPiso = pisoDeCocheras ? ` · ${t('plano.cocherasTitulo')}` : pisoDeAmenities ? ` · ${t('plano.amenities')}` : '';
  const amenityWhere = amenitiesWhereLabel(placedAmenities, building.floors, locale);
  const mobilePhotos = selectedUnit
    ? [...new Set([selectedUnit.interiorImageUrl, ...(selectedUnit.galleryImages ?? [])].filter((x): x is string => !!x))]
    : [];

  // ── Panel de la unidad (escritorio) ─────────────────────────────
  // Mismo armado que la propuesta de diseño: arriba lo que es (edificio ·
  // modelo), el nombre grande y un resumen de una línea; los dos botones
  // (primario relleno, secundario con borde); las características en dos
  // columnas; un link a ubicación y la siguiente disponible.
  const unitIsDwellingSel = !!selectedUnit && !unitIsLand && unitIsDwellingCat(selectedUnit);
  const panelEyebrow = selectedUnit
    ? [building.name, hasFloorStep ? pisoLabel(selectedUnit.floor, t) : null, !unitIsLand && selectedUnit.modelName ? selectedUnit.modelName : null]
        .filter(Boolean).join(' · ')
    : '';
  const panelSummary = selectedUnit
    ? [
        unitIsDwellingSel ? (selectedUnit.bedrooms === 0 ? t('plano.monoambiente') : t('plano.dormCorto', { n: selectedUnit.bedrooms })) : null,
        unitIsDwellingSel && selectedUnit.bathrooms > 0 ? t('plano.banos', { count: selectedUnit.bathrooms }) : null,
        selectedUnit.totalArea > 0 ? `${selectedUnit.totalArea} m²` : null,
      ].filter(Boolean).join(' · ')
    : '';
  const selOrientation = orientationLabel(selectedUnit?.orientation, locale);
  const panelFeatures: { icon: FeatureIcon; label: string }[] = selectedUnit
    ? ([
        // Cubiertos y totales solo si son distintos: iguales repetían el número.
        !unitIsLand && selectedUnit.innerArea > 0
          ? { icon: 'area', label: t('plano.m2Cubiertos', { m2: selectedUnit.innerArea }) }
          : selectedUnit.totalArea > 0 ? { icon: 'area', label: t('plano.m2Totales', { m2: selectedUnit.totalArea }) } : null,
        !unitIsLand && selectedUnit.innerArea > 0 && selectedUnit.totalArea > selectedUnit.innerArea
          ? { icon: 'area', label: t('plano.m2Totales', { m2: selectedUnit.totalArea }) } : null,
        unitIsDwellingSel
          ? { icon: 'bed', label: selectedUnit.bedrooms === 0 ? t('plano.monoambiente') : t('plano.dormitorios', { count: selectedUnit.bedrooms }) } : null,
        unitIsDwellingSel && selectedUnit.bathrooms > 0 ? { icon: 'bath', label: t('plano.banos', { count: selectedUnit.bathrooms }) } : null,
        !unitIsLand && unitIsDwellingSel
          ? { icon: 'garage', label: (selectedUnit.garageSpaces ?? 0) === 0 ? t('plano.sinCochera') : t('plano.cocheras', { count: selectedUnit.garageSpaces ?? 0 }) } : null,
        selOrientation ? { icon: 'orientation', label: t('plano.orientacionValor', { o: selOrientation }) } : null,
        !unitIsLand && (selectedUnit.lotSize ?? 0) > 0 ? { icon: 'lot', label: t('plano.loteM2', { m2: selectedUnit.lotSize! }) } : null,
        !unitIsLand && selectedUnit.balconyArea > 0 ? { icon: 'balcony', label: t('plano.balconM2', { m2: selectedUnit.balconyArea }) } : null,
        !unitIsLand && selectedUnit.externalArea > 0 ? { icon: 'external', label: t('plano.areaExterna', { m2: selectedUnit.externalArea }) } : null,
        !unitIsLand && selectedUnit.hasServiceRoom ? { icon: 'extra', label: t('plano.cuartoServicio') } : null,
      ].filter(Boolean) as { icon: FeatureIcon; label: string }[])
    : [];
  // "Recorrer en 3D" solo si la unidad tiene algo que recorrer; si no, se
  // promete lo que no hay.
  const selHas3d = !!selectedUnit && !!(selectedUnit.tourData?.nodes?.length || selectedUnit.tourImageUrl || selectedUnit.floorPlan3dUrl || selectedUnit.plan3dUrl);
  const enterOnPlan = {
    label: selectedSold ? t('plano.verLaUnidad') : t('plano.ingresarUnidad'),
    onClick: handleEnterUnit,
  };
  // ¿La unidad elegida ya muestra su etiqueta (pill) en el plano de escritorio?
  // Ahí el atajo va pegado a la etiqueta; si no, junto a su marca.
  const selectedDot = selectedUnit ? floor?.unitDots.find(d => d.unitId === selectedUnit.id) : undefined;
  const selectedHasPill = layers.etiquetas && !!selectedDot;
  const nextPanelLabel = nextAvailableUnit
    ? [
        nextAvailableUnit.name,
        !unitIsLand && unitIsDwellingCat(nextAvailableUnit) ? (nextAvailableUnit.bedrooms === 0 ? t('plano.monoambiente') : t('plano.dormCorto', { n: nextAvailableUnit.bedrooms })) : null,
        nextAvailableUnit.totalArea > 0 ? `${nextAvailableUnit.totalArea} m²` : null,
        showPrice && nextAvailableUnit.price ? formatPrice(nextAvailableUnit.price, nextAvailableUnit.currency, locale) : null,
      ].filter(Boolean).join(' · ')
    : '';

  const panelContent = selectedUnit ? (
    <div className="flex flex-col text-[#1F1E1C]">
      {/* Foto de portada */}
      {/* sheet-cover: en la hoja inferior la foto va como tarjeta (ver UnitSheet). */}
      <div className="sheet-cover relative h-[190px] bg-gray-100 flex-shrink-0">
        {selectedUnit.interiorImageUrl && (
          <Image
            src={selectedUnit.interiorImageUrl}
            alt={t('plano.interior')}
            fill
            sizes="(max-width: 768px) 100vw, 380px"
            priority
            placeholder={BLUR}
            blurDataURL={shimmerDataUrl(380, 190)}
            className="object-cover"
          />
        )}
        {showStatus && (
          <span
            className="absolute top-3 left-3 h-[26px] px-2.5 flex items-center gap-1.5 bg-white/95 rounded-full text-[11px] font-semibold"
            style={{ color: statusInk(selectedUnit.status) }}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getStatusColor(selectedUnit.status) }} aria-hidden="true" />
            {getStatusLabel(selectedUnit.status, locale)}
          </span>
        )}
        <button
          type="button"
          onClick={handleShare}
          aria-label={t('plano.compartirUnidad')}
          className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-white/95 flex items-center justify-center text-[#2B2A28]"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
          </svg>
        </button>
      </div>

      <div className="px-5 xl:px-6 pt-5 pb-6 flex flex-col">
        <div className="flex flex-col gap-1">
          {panelEyebrow && <p className="text-[11.5px] text-[#6B655D]">{panelEyebrow}</p>}
          <h2 className="text-[24px] leading-[1.15] font-semibold tracking-[-0.01em]">{selectedUnit.name}</h2>
          {panelSummary && <p className="text-[13px] text-[#3D3A36]">{panelSummary}</p>}
        </div>

        {showPrice && selectedUnit.price ? (
          <div className="flex items-end justify-between gap-3 mt-4">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold tracking-[0.14em] text-[#6B655D]">{priceCaption}</p>
              <p className="text-[22px] leading-none font-light mt-1.5">{formatPrice(selectedUnit.price, selectedUnit.currency, locale)}</p>
            </div>
            {pricePerM2 && <span className="text-[11px] text-[#6B655D] pb-0.5 shrink-0">{pricePerM2}/m²</span>}
          </div>
        ) : null}

        {/* Un solo sistema de botones: primario relleno (texto claro),
            secundario con borde; mismo alto y ancho completo. */}
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" onClick={handleEnterUnit} className={PRIMARY_BTN}>
            {selectedSold ? t('plano.verLaUnidad') : selHas3d ? t('plano.recorrerUnidad3d') : t('plano.ingresarUnidad')}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
          {showLeads && (
            <button
              type="button"
              onClick={() => contactModal.open(undefined, { unit: selectedUnit })}
              className={SECONDARY_BTN}
            >
              {showPrice && !selectedUnit.price ? t('plano.consultarPrecio') : t('plano.consultarUnidad')}
            </button>
          )}
        </div>

        {panelFeatures.length > 0 && (
          <div className="mt-5 flex flex-col gap-2.5">
            <h3 className="text-[10px] font-semibold tracking-[0.14em] text-[#6B655D]">
              {unitIsLand ? t('plano.datosLote') : t('plano.caracteristicas')}
            </h3>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[12.5px] text-[#2B2A28]">
              {panelFeatures.map(f => (
                <li key={f.label} className="flex items-start gap-2">
                  <span className="shrink-0 text-[#6B655D]" aria-hidden="true">{FEATURE_ICONS[f.icon]}</span>
                  <span className="min-w-0">{f.label}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!unitIsLand && (
          <IncludesBlock
            unit={selectedUnit}
            canGoSpot={floorId => floorNumberById(floorId) !== undefined}
            onGoSpot={i => handleGoUnitSpot(selectedUnit, i)}
            amenityCount={buildingAmenityCount}
            amenityWhere={amenityWhere}
            onGoAmenities={
              mainAmenityFloorNumber !== undefined
                ? () => goToFloor(mainAmenityFloorNumber)
                : buildingAmenityCount > 0 ? () => handleEnterUnitTab('amenities') : undefined
            }
          />
        )}

        {pointsOfInterest.length > 0 && (
          <button
            type="button"
            onClick={() => handleEnterUnitTab('ubicacion')}
            className="hit-44 mt-3 self-start min-h-8 flex items-center gap-1 text-[12.5px] font-semibold text-[var(--theme-accent-strong)] underline underline-offset-[3px] hover:no-underline"
          >
            {t('plano.verUbicacionAlrededores')}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        )}

        {nextAvailableUnit && (
          <div className="mt-3 pt-3.5 border-t border-[#E6E1DA] flex items-center justify-between gap-3">
            <div className="min-w-0 flex flex-col gap-0.5">
              <p className="text-[10px] font-semibold tracking-[0.14em] text-[#6B655D]">{t('plano.siguienteDisponible')}</p>
              <p className="text-[12.5px] font-semibold truncate">{nextPanelLabel}</p>
            </div>
            <button
              type="button"
              onClick={handleGoNextAvailable}
              aria-label={t('plano.verUnidadN', { nombre: nextAvailableUnit.name })}
              className="hit-44 w-8 h-8 shrink-0 rounded-[8px] border border-[#CFC7BC] bg-white flex items-center justify-center text-[#2B2A28] hover:bg-gray-50 transition-colors"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </div>
        )}
      </div>
    </div>
  ) : selectedAmenity && floor ? (
    <AmenityPanel
      amenity={selectedAmenity}
      floorLabel={floorName(floor, locale)}
      tourHref={selectedAmenity.tourNodeId
        ? selectedAmenity.buildingId
          ? `${basePath}/edificio/${selectedAmenity.buildingId}/recorrido?focus=${selectedAmenity.tourNodeId}`
          : `${basePath}/recorrido?focus=${selectedAmenity.tourNodeId}`
        : null}
      amenitiesHref={`${basePath}/amenities`}
      siblings={floorAmenities.length > 1
        ? floorAmenities.filter(a => a.id !== selectedAmenity.id)
        : placedAmenities.filter(a => a.id !== selectedAmenity.id)}
      siblingsTitle={floorAmenities.length > 1 ? t('plano.enEstePiso') : t('plano.otrasAmenities')}
      siblingFloorLabel={a => {
        const f = building.floors.find(fl => fl.id === a.floorId);
        return f ? floorName(f, locale) : '';
      }}
      onSelectSibling={handleSelectAmenity}
      next={nextAvailableUnit && nextAvailableLabel ? { label: nextAvailableLabel, onClick: handleGoNextAvailable } : null}
    />
  ) : selectedSpot && floor ? (
    <SpotPanel
      spot={selectedSpot}
      floorLabel={floorName(floor, locale)}
      buildingName={building.name}
      showStatus={showStatus}
      showPrice={showPrice}
      onGoOwner={() => {
        setRequestedFloor(selectedSpot.unit.floor);
        handleSelectUnit(selectedSpot.unit);
      }}
    />
  ) : isSpecialFloor && floor ? (
    <div className="flex flex-col">
      <div className="relative h-[200px] bg-gray-900 overflow-hidden">
        {floor.planImage && (
          <Image
            src={floor.planImage}
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 336px"
            priority
            placeholder={BLUR}
            blurDataURL={shimmerDataUrl(336, 200)}
            className="object-cover opacity-30 blur-[2px]"
          />
        )}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
          <p className="text-[26px] leading-[1.15] font-light text-white">{building.name}</p>
          <span className="px-3.5 py-1.5 bg-white/95 rounded-full text-[11.5px] font-semibold text-gray-900">
            {pisoLabel(activeFloor, t)}
          </span>
        </div>
      </div>
      <div className="p-[18px]">
        <h3 className="text-base font-semibold text-gray-900">{floorKindLabel(floor.floorKind!, locale)}</h3>
        <p className="text-[12.5px] leading-[1.65] text-gray-500 mt-2">
          {floor.floorKindDescription || t('plano.sinUnidadesUso', { uso: floorKindLabel(floor.floorKind!, locale).toLowerCase() })}
        </p>
        {nextAvailableUnit && (
          <button
            onClick={handleGoNextAvailable}
            className={`mt-4 w-full ${PRIMARY_BTN}`}
          >
            {t('plano.verUnidadesDisponibles')}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        )}
      </div>
    </div>
  ) : (
    <div className="p-[18px]">
      {unitsOnFloor.length === 0 ? (
        // Piso sin unidades (terraza, amenities sin marcar como tales):
        // pedir que se elija una unidad no tenía sentido.
        <>
          <h3 className="text-base font-semibold text-gray-900 mb-2">{floorLabel}</h3>
          <p className="text-sm text-gray-500 leading-relaxed">
            {floorAmenities.length > 0
              ? t('plano.sinUnidadesAca', { count: floorAmenities.length, nombres: floorAmenities.map(a => a.name).join(', ') })
              : t('plano.sinUnidades')}
          </p>
          {nextAvailableUnit && (
            <button
              onClick={handleGoNextAvailable}
              className={`mt-4 w-full ${PRIMARY_BTN}`}
            >
              {t('plano.verUnidadesDisponibles')}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          )}
        </>
      ) : (
        <>
          <h3 className="text-base font-semibold text-gray-900 mb-2">{t('plano.resumen.titulo')}</h3>
          <p className="text-sm text-gray-500 leading-relaxed">
            {t('plano.resumen.ayuda')}
          </p>
        </>
      )}
    </div>
  );

  return (
    // Mobile: una pantalla de app (piso, plano, unidades y lo elegido), sin
    // scroll de página; por debajo de 560 px de alto, scrollea.
    // wide: piso mínimo de alto (34rem): en un celular horizontal (390 px de
    // alto) el layout de escritorio dejaba ~130 px de plano, tapado a medias
    // por la franja de unidades.
    <div className="flex flex-col wide:flex-row h-[calc(100dvh-4rem)] min-h-[560px] wide:min-h-0 wide:h-[max(34rem,calc(100dvh-4rem))] overflow-hidden bg-white">

      {/* ── Franja superior (solo pantallas angostas): torre, filtro y
          selector de piso. ─────────────────────────────────────────── */}
      <div className={`order-1 wide:hidden w-full flex-none flex-col gap-2.5 bg-white px-4 pt-3 ${buildings.length > 1 || hasFloorStep ? 'flex' : 'hidden'}`}>
        {buildings.length > 1 && (
          // Centrado, con la pastilla que se desliza (como Pisos / Plantas).
          <div data-building-tabs="" className="self-center max-w-full">
            <Segmented
              className="min-w-[240px] max-w-full"
              ariaLabel={t('plano.edificios')}
              value={shownBuilding}
              onChange={handleSwitchBuilding}
              options={buildings.map(b => ({ value: b.id, label: b.name }))}
            />
          </div>
        )}

        {/* Fachada / Plantas: arriba, fuera del plano — flotando encima
            tapaba unidades. En mobile no se ofrece el modelo 3D. Solo en
            formas con pisos de verdad: un dúplex, una casa o un loteo
            tienen un único plano y la lista de pisos no tiene sentido. */}
        {hasFloorStep && (
          <div className="flex items-center gap-2">
            <Segmented
              className="flex-1"
              ariaLabel={t('plano.vista')}
              value={mobileView}
              onChange={setMobileView}
              options={[{ value: 'pisos', label: t('plano.vista.pisos') }, { value: 'plantas', label: t('plano.vista.plantas') }]}
            />
          </div>
        )}
      </div>

      {/* ── Panel de la unidad ───────────────────────────────────── */}
      {/* En mobile la misma ficha va en la hoja inferior (ver UnitSheet). */}
      <aside className="hidden wide:flex order-1 w-[320px] xl:w-[344px] flex-none flex-col bg-white border-r border-gray-100 overflow-y-auto max-h-[max(34rem,calc(100dvh-4rem))]">
        {panelContent}
      </aside>

      {/* ── Área principal del plano ─────────────────────────────── */}
      {/* En mobile es una columna: el plano con el selector de piso al
          costado, la leyenda y el resumen del piso. Nada flota encima del
          plano — los botones tapaban unidades. */}
      <div className="order-2 flex-1 min-h-0 relative flex flex-col wide:block wide:min-w-0 overflow-hidden">

        {/* Overlay superior — solo desktop. */}
        <div className="hidden wide:flex absolute top-3.5 left-3.5 right-3.5 z-20 items-start justify-between gap-3 pointer-events-none">
          <div className="flex flex-col items-start gap-2 pointer-events-auto min-w-0">
            {showStatus && (
              // Un switch de verdad (antes una pastilla con un puntito que no
              // se leía como prendido/apagado). Prendido va oscuro, no verde:
              // el verde queda solo para el estado "disponible".
              <button
                type="button"
                role="switch"
                aria-checked={onlyAvailable}
                onClick={() => setOnlyAvailable(v => !v)}
                className="h-11 pl-2 pr-3.5 flex items-center gap-2.5 rounded-full bg-white/95 shadow-sm text-[13px] font-medium text-gray-800"
              >
                <span
                  aria-hidden="true"
                  className="relative w-9 h-5 rounded-full shrink-0 transition-colors duration-200"
                  style={{ background: onlyAvailable ? '#1b1e1c' : 'rgba(27,30,28,.45)' }}
                >
                  <span
                    className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-200"
                    style={{ transform: onlyAvailable ? 'translateX(16px)' : 'none' }}
                  />
                </span>
                {t('plano.soloDisponibles')}
              </button>
            )}
            {activeBimModel && (
              <button
                onClick={() => setShowBim(true)}
                className="h-[26px] px-3 flex items-center gap-1.5 rounded-full bg-gray-900 text-white shadow-sm text-[11px] font-semibold transition-colors hover:bg-gray-800"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9" />
                </svg>
                {t('plano.modeloBim')}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 pointer-events-auto shrink-0">
            {buildings.length > 1 && (
              <div data-building-tabs="" role="group" aria-label={t('plano.edificios')} className="h-11 flex items-center gap-1 p-1 bg-white/95 rounded-full shadow-sm">
                {buildings.map(b => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleSwitchBuilding(b.id)}
                    aria-pressed={b.id === shownBuilding}
                    className={`h-9 px-4 rounded-full text-[13px] font-semibold transition-colors ${
                      b.id === shownBuilding ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}
            {/* Brújula y capas juntas, en una sola barra de controles. */}
            <div className="h-11 flex items-center bg-white/95 rounded-full shadow-sm">
              <CompassBadge />
              {layerOptions.length > 0 && (
                <LayersToggle
                  options={layerOptions}
                  layers={layers}
                  onToggleLayer={key => setLayers(l => ({ ...l, [key]: !l[key] }))}
                  open={layersOpen}
                  onOpenChange={setLayersOpen}
                />
              )}
            </div>
          </div>
        </div>

        {/* Mobile: el plano a todo el ancho. En escritorio este envoltorio
            desaparece (contents) y el plano ocupa todo el área. */}
        {verPisos && (
          <div className="wide:hidden flex-1 min-h-0 flex flex-col gap-2 px-4 pt-3">
            <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {floorNumbers.map((num, i) => {
                const fl = building.floors.find(f => f.number === num);
                const kind = fl?.floorKind;
                const special = !!kind && kind !== 'units';
                const fu = getUnitsByBuildingAndFloor(allUnits, building.id, num);
                const fa = fu.filter(u => u.status === 'available');
                const hasAmen = placedAmenities.some(a => a.floorId === fl?.id);
                const info = special
                  ? (kind === 'parking' ? t('plano.cocherasTitulo') : floorKindLabel(kind!, locale))
                  : fu.length === 0
                    ? (hasAmen ? t('plano.amenities') : '')
                    : showStatus ? (fa.length ? t('plano.disponiblesDe', { n: fa.length, total: fu.length }) : t('plano.agotado')) : t('plano.nUnidades', { n: fu.length });
                const nombrePiso = fl ? floorName(fl, locale) : t('plano.piso.n', { n: num });
                const free = !special && showStatus && fa.length > 0;
                const amenityBand = (special && kind === 'amenity') || (fu.length === 0 && hasAmen);
                const active = requestedFloor === num;
                return (
                  <motion.button
                    key={num}
                    type="button"
                    onClick={() => { goToFloor(num); setMobileView('plantas'); }}
                    aria-current={active ? 'true' : undefined}
                    initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={stagger(i, reducedMotion)}
                    className={`shrink-0 min-h-12 flex items-center justify-between gap-3 px-4 rounded-xl border text-left transition-[background-color,border-color,transform] duration-200 active:scale-[0.985] ${
                      active ? 'border-gray-900 bg-[#F3F5F7]' : amenityBand ? 'border-[#E4DED6] bg-[#F7F3EE]' : 'border-[#DADDE1] bg-white'
                    }`}
                  >
                    <span className="text-[15px] font-bold text-gray-900">{nombrePiso}</span>
                    {info && (
                      <span className={`text-[13px] font-semibold ${free ? 'text-[#2E7D4F]' : amenityBand ? 'text-[#7A6A58]' : 'text-[#6B7075]'}`}>{info}</span>
                    )}
                  </motion.button>
                );
              })}
            </div>
            <span className="flex-none text-xs text-[#5F6368]">{t('plano.piso.tocaUno')}</span>
          </div>
        )}

        <div className={`${verPisos ? 'hidden' : 'flex motion-safe:animate-[fade-in_260ms_ease-out]'} flex-1 min-h-0 pt-1 wide:contents`}>
        {/* Plano + marcas de unidad */}
        <div
          ref={planAreaRef}
          className={`relative wide:absolute wide:inset-0 flex-1 min-w-0 min-h-[160px] wide:min-h-0 bg-white wide:bg-transparent overflow-hidden wide:overflow-visible flex items-center justify-center ${PLAN_PADDING} cursor-grab active:cursor-grabbing`}
        >
          {showBim && activeBimModel ? (
            <div className="absolute inset-0 z-30 bg-gray-900 pointer-events-auto">
              {/* Oscuro y con texto: el visor BIM (y su pantalla de carga) es
                  blanco — una X blanca translúcida no se veía. A la
                  izquierda, lejos del selector Modelo 3D / Imágenes del centro. */}
              <button
                onClick={() => setShowBim(false)}
                className="hidden wide:flex absolute top-3.5 left-3.5 z-40 h-10 px-4 items-center gap-2 rounded-full bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold shadow-lg transition-colors"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
                </svg>
                {t('plano.volverPlano')}
              </button>
              <BimUnifiedViewer
                geometryUrl={activeBimModel.geometryUrl}
                coverImage={activeBimModel.coverImage}
                galleryImages={activeBimModel.galleryImages}
                title={activeBimModel.title}
              />
            </div>
          ) : floor && floor.planImage ? (
            // Cada piso es una capa propia: al cambiar, la que sale y la que
            // entra se cruzan con la animación de profundidad (ver
            // floorLayerVariants) y cada piso arranca con su zoom de fábrica.
            <AnimatePresence initial={false} custom={trip}>
            <motion.div
              key={floor.number}
              custom={trip}
              variants={floorLayerVariants(reducedMotion)}
              initial="enter"
              animate="center"
              exit="exit"
              className={`absolute inset-0 flex items-center justify-center ${PLAN_PADDING}`}
            >
            {/* Hasta conocer el área y la forma del plano, el plano espera
                invisible y después aparece con un fundido: antes se veía un
                cuadro con el ajuste provisorio y saltaba al encuadre final
                (al entrar y, sobre todo, al pasar de un edificio a otro). */}
            <div
              className="w-full h-full"
              style={{ opacity: planReady ? 1 : 0, transition: reducedMotion ? undefined : 'opacity 300ms cubic-bezier(0.2, 0.8, 0.2, 1)' }}
            >
            <TransformWrapper
              // Con el tamaño del área en la key: si cambia (en mobile, al
              // aparecer la tarjeta de abajo), el plano se vuelve a centrar
              // en vez de quedar corrido con el centrado del tamaño viejo.
              key={`${floor.planImage}-${planFitSize && planArea ? `${Math.round(planArea.w)}x${Math.round(planArea.h)}` : 'pending'}`}
              initialScale={1}
              initialPositionX={planStart?.x}
              initialPositionY={planStart?.y}
              minScale={0.5}
              maxScale={4}
              centerOnInit={!planStart}
              centerZoomedOut
              wheel={PLAN_WHEEL}
              doubleClick={{ disabled: false, step: 0.5 }}
              pinch={{ step: 5 }}
            >
              {() => (
                <>
                  <TransformComponent
                    wrapperClass="!w-full !h-full"
                    contentClass="relative"
                    contentStyle={planFitSize ? { width: planFitSize.w, height: planFitSize.h } : { width: '100%', maxWidth: 1400 }}
                  >
                    <Image
                      src={floor.planImage}
                      alt={floor.label}
                      fill
                      sizes={PLAN_SIZES}
                      priority
                      unoptimized={floor.planImage.endsWith('.svg')}
                      className="object-contain select-none pointer-events-none"
                      draggable={false}
                      onLoad={e => {
                        // Por si el <Image> carga antes que la precarga.
                        const img = e.currentTarget;
                        const src = floor.planImage;
                        if (img.naturalWidth && img.naturalHeight) {
                          const ratio = img.naturalWidth / img.naturalHeight;
                          setPlanRatios(prev => (prev[src] ? prev : { ...prev, [src]: ratio }));
                        }
                      }}
                    />

                    {polygonUnits.length > 0 && (
                      <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                        {polygonUnits.map(unit => (
                          <polygon
                            key={unit.id}
                            points={unit.polygon!.map(p => `${p.x},${p.y}`).join(' ')}
                            vectorEffect="non-scaling-stroke"
                            className={`unit-hover-zone pointer-events-auto${layers.siluetas ? ' unit-hover-zone--outlined' : ''}${hoveredUnit === unit.id ? ' unit-hover-zone--active' : ''}`}
                            opacity={passesFilter(unit) ? 1 : 0.3}
                            onMouseEnter={() => setHoveredUnit(unit.id)}
                            onMouseLeave={() => setHoveredUnit(null)}
                            onFocus={() => setHoveredUnit(unit.id)}
                            onBlur={() => setHoveredUnit(null)}
                            onClick={() => handleSelectUnit(unit)}
                            role="button"
                            tabIndex={0}
                            aria-label={t('plano.seleccionar', { nombre: unit.name })}
                            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleSelectUnit(unit); } }}
                          />
                        ))}
                      </svg>
                    )}

                    {(floorSpots.length > 0 || floorAmenities.some(a => a.polygon)) && (
                      <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                        {floorSpots.map(sp => {
                          const cur = selectedSpot?.key === sp.key;
                          const c = showStatus ? getStatusColor(sp.unit.status) : '#4c5f54';
                          return (
                            <polygon
                              key={sp.key}
                              points={sp.spot.polygon.map(p => `${p.x},${p.y}`).join(' ')}
                              vectorEffect="non-scaling-stroke"
                              fill={cur ? c : `${c}2e`}
                              stroke={cur ? '#1b1e1c' : `${c}a6`}
                              strokeWidth={cur ? 2 : 1.5}
                              opacity={passesFilter(sp.unit) ? 1 : 0.3}
                              className="pointer-events-auto cursor-pointer transition-all"
                              onClick={() => selectOther('spot', sp.key, activeFloor)}
                              role="button"
                              tabIndex={0}
                              aria-label={`${spotLabel(sp, locale)} · ${sp.unit.name}`}
                              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectOther('spot', sp.key, activeFloor); } }}
                            />
                          );
                        })}
                        {floorAmenities.map(a => {
                          const cur = selectedAmenity?.id === a.id;
                          if (!a.polygon || (!layers.siluetas && !cur)) return null;
                          return (
                            <polygon
                              key={a.id}
                              points={a.polygon.map(p => `${p.x},${p.y}`).join(' ')}
                              vectorEffect="non-scaling-stroke"
                              fill={cur ? 'rgba(150,134,118,.26)' : 'rgba(150,134,118,.12)'}
                              stroke={cur ? AMENITY_COLOR : 'rgba(150,134,118,.7)'}
                              strokeWidth={1.5}
                              strokeDasharray="5 4"
                              opacity={onlyAvailable ? 0.55 : 1}
                              className="pointer-events-auto cursor-pointer"
                              onClick={() => selectOther('amenity', a.id, activeFloor)}
                            />
                          );
                        })}
                      </svg>
                    )}

                    {layers.etiquetas && floorSpots.map(sp => {
                      const cur = selectedSpot?.key === sp.key;
                      return (
                        <span
                          key={`lbl-${sp.key}`}
                          className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none text-[9.5px] font-semibold whitespace-nowrap"
                          style={{
                            left: `${sp.center.x}%`, top: `${sp.center.y}%`,
                            color: cur ? '#fff' : '#1b1e1c',
                            opacity: passesFilter(sp.unit) ? 1 : 0.35,
                          }}
                        >
                          {sp.spot.label || sp.unit.name}
                        </span>
                      );
                    })}

                    {floorAmenities.map(a => {
                      const cur = selectedAmenity?.id === a.id;
                      if (!a.pin) return null;
                      if (layers.fotos && a.images[0]) {
                        return (
                          <button
                            key={`am-foto-${a.id}`}
                            onClick={() => selectOther('amenity', a.id, activeFloor)}
                            aria-label={t('plano.ver', { nombre: a.name })}
                            className="absolute z-10 pointer-events-auto -translate-x-1/2 -translate-y-1/2 w-[126px] bg-white rounded-[10px] overflow-hidden text-left transition-shadow"
                            style={{ left: `${a.pin.x}%`, top: `${a.pin.y}%`, boxShadow: cur ? `0 0 0 2px ${AMENITY_COLOR}, 0 12px 30px rgba(27,30,28,.24)` : '0 12px 30px rgba(27,30,28,.24)' }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={a.images[0]} alt="" className="block w-full h-[68px] object-cover" />
                            <span className="block px-2 pt-1.5 pb-[7px]">
                              <span className="block text-[10.5px] font-semibold text-gray-900 truncate">{a.name}</span>
                              <span className="block text-[9.5px] text-[#83978c] mt-0.5 truncate">{t('plano.amenity')}{a.specs?.[0] ? ` · ${a.specs[0].value}` : ''}</span>
                            </span>
                          </button>
                        );
                      }
                      if (!layers.etiquetas && !cur) return null;
                      return (
                        <button
                          key={`am-${a.id}`}
                          onClick={() => selectOther('amenity', a.id, activeFloor)}
                          aria-label={t('plano.ver', { nombre: a.name })}
                          className="absolute pointer-events-auto -translate-x-1/2 -translate-y-1/2 flex items-center gap-[7px] rounded-lg font-semibold whitespace-nowrap border-[1.5px] transition-all"
                          style={{
                            left: `${a.pin.x}%`, top: `${a.pin.y}%`,
                            zIndex: cur ? 12 : 11,
                            borderColor: AMENITY_COLOR,
                            padding: cur ? '6px 13px' : '5px 11px',
                            fontSize: cur ? 12.5 : 11.5,
                            background: cur ? AMENITY_COLOR : '#fff',
                            color: cur ? '#fff' : AMENITY_TEXT,
                            boxShadow: cur ? '0 5px 16px rgba(27,30,28,.3)' : '0 2px 10px rgba(27,30,28,.16)',
                            opacity: onlyAvailable ? 0.55 : 1,
                          }}
                        >
                          <AmenityMarkerIcon color={cur ? '#fff' : AMENITY_TEXT} size={8} />
                          {a.name}
                        </button>
                      );
                    })}

                    {hoveredUnit && (() => {
                      const hu = polygonUnits.find(u => u.id === hoveredUnit);
                      const poly = hu?.polygon;
                      if (!hu || !poly || poly.length === 0) return null;
                      // Si la unidad ya tiene su propia etiqueta (pill) visible,
                      // esa etiqueta muestra la info al hacer hover/selección —
                      // esta tarjeta queda solo para unidades sin etiqueta cargada.
                      const dotForUnit = floor.unitDots.find(d => d.unitId === hu.id);
                      if (layers.etiquetas && dotForUnit && dotForUnit.style !== 'dot') return null;
                      // La elegida ya muestra su tarjeta (con la franja para ingresar).
                      if (hu.id === selectedUnit?.id) return null;
                      const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
                      const cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
                      return (
                        <div className="absolute z-10 pointer-events-none" style={{ left: `${cx}%`, top: `${cy}%`, transform: 'translate(-50%, -50%)' }}>
                          <div className="bg-white shadow-lg rounded-lg px-3 py-1.5 text-center whitespace-nowrap border border-gray-100">
                            <p className="text-xs font-semibold text-gray-900">{hu.name}</p>
                            <p className="text-[10px] text-gray-500">{!unitIsLand && hu.modelName ? `${hu.modelName} · ` : ''}{hu.totalArea}m²</p>
                          </div>
                        </div>
                      );
                    })()}

                    {layers.fotos && polygonUnits.map(unit => {
                      if (!unit.interiorImageUrl) return null;
                      const poly = unit.polygon!;
                      const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
                      const cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
                      return (
                        <button
                          key={`foto-${unit.id}`}
                          onClick={() => handleSelectUnit(unit)}
                          aria-label={t('plano.ver', { nombre: unit.name })}
                          className="absolute pointer-events-auto -translate-x-1/2 -translate-y-1/2 rounded-lg overflow-hidden ring-2 ring-white shadow-lg hover:ring-emerald-400 transition-all"
                          style={{ left: `${cx}%`, top: `${cy}%`, width: 52, height: 52, opacity: passesFilter(unit) ? 1 : 0.3 }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={unit.interiorImageUrl} alt="" className="w-full h-full object-cover" />
                        </button>
                      );
                    })}

                    {layers.etiquetas && (
                      <motion.div
                        initial="hidden"
                        animate="visible"
                        variants={{ hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: 0.05 } } }}
                        className="absolute inset-0 pointer-events-none hidden wide:block"
                      >
                        {floor.unitDots.map(dot => {
                          const unit = unitsOnFloor.find(u => u.id === dot.unitId);
                          if (!unit) {
                            return (
                              <div
                                key={dot.unitId}
                                className="absolute pointer-events-auto"
                                style={{ left: `${dot.x}%`, top: `${dot.y}%`, transform: 'translate(-50%, -50%)' }}
                                title={t('plano.unidadSinCargar', { id: dot.unitId })}
                              >
                                <div className="w-6 h-6 rounded-full bg-gray-200 border-2 border-dashed border-gray-400 flex items-center justify-center text-gray-500 text-[11px] font-bold shadow-sm">?</div>
                              </div>
                            );
                          }
                          return (
                            <UnitDotMarker
                              key={dot.unitId} dot={dot} unit={unit}
                              isSelected={selectedUnit?.id === dot.unitId}
                              onSelect={handleSelectUnit}
                              showStatus={showStatus}
                              dimmed={!passesFilter(unit)}
                              isHovered={hoveredUnit === dot.unitId}
                              onHoverChange={hovered => setHoveredUnit(hovered ? dot.unitId : null)}
                              unitIsLand={unitIsLand}
                              enter={enterOnPlan}
                            />
                          );
                        })}
                      </motion.div>
                    )}

                    {/* Escritorio: si la unidad elegida no tiene etiqueta a la
                        vista (sin pin cargado o capa de etiquetas apagada),
                        su tarjeta con la franja para ingresar va sobre la marca. */}
                    <AnimatePresence>
                      {selectedUnit && selectedUnit.floor === activeFloor && !selectedHasPill && (() => {
                        const at = unitMarkPoint(selectedUnit);
                        if (!at) return null;
                        return (
                          <motion.div
                            key={`enter-${selectedUnit.id}`}
                            initial={{ opacity: 0, scale: 0.92, x: '-50%', y: '-50%' }}
                            animate={{ opacity: 1, scale: 1, x: '-50%', y: '-50%' }}
                            exit={{ opacity: 0, scale: 0.92, x: '-50%', y: '-50%' }}
                            transition={{ duration: 0.18, ease: 'easeOut' }}
                            className="hidden wide:block absolute z-30 pointer-events-auto"
                            style={{ left: `${at.x}%`, top: `${at.y}%` }}
                          >
                            <SelectedUnitCard unit={selectedUnit} color={unitMarkColor(selectedUnit)} unitIsLand={unitIsLand} enter={enterOnPlan} />
                          </motion.div>
                        );
                      })()}
                    </AnimatePresence>

                    {/* Mobile: cada unidad marcada en el plano — su silueta
                        pintada por estado y el número encima, sin pines (las
                        etiquetas grandes se pisaban y tapaban el plano). La
                        elegida, rellena; las demás, translúcidas. */}
                    <svg className="wide:hidden absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                      {polygonUnits.map(unit => {
                        const c = unitMarkColor(unit);
                        const cur = selectedUnit?.id === unit.id;
                        return (
                          <polygon
                            key={unit.id}
                            points={unit.polygon!.map(p => `${p.x},${p.y}`).join(' ')}
                            vectorEffect="non-scaling-stroke"
                            // Como estilo (no atributo) para que el cambio de
                            // selección se funda en vez de saltar.
                            style={{
                              fill: cur ? `${c}d9` : `${c}52`,
                              stroke: cur ? '#fff' : c,
                              strokeWidth: cur ? 2.5 : 1.5,
                              opacity: passesFilter(unit) ? 1 : 0.35,
                              transition: 'fill 260ms ease-out, stroke 260ms ease-out, stroke-width 260ms ease-out, opacity 260ms ease-out',
                            }}
                            className="pointer-events-auto cursor-pointer"
                            onClick={() => handleSelectUnit(unit)}
                            role="button"
                            aria-pressed={cur}
                            aria-label={t(unitIsLand ? 'plano.lote' : 'plano.unidad', { nombre: unit.name }) + (showStatus ? `, ${getStatusLabel(unit.status, locale)}` : '')}
                          />
                        );
                      })}
                    </svg>
                    <div className="wide:hidden absolute inset-0 pointer-events-none">
                      {unitsOnFloor.map(unit => {
                        const at = unitMarkPoint(unit);
                        if (!at) return null;
                        const cur = selectedUnit?.id === unit.id;
                        const hasShape = !!unit.polygon?.length;
                        return (
                          <span
                            key={unit.id}
                            className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 whitespace-nowrap"
                            style={{ left: `${at.x}%`, top: `${at.y}%`, opacity: passesFilter(unit) ? 1 : 0.4, zIndex: cur ? 2 : 1 }}
                          >
                            {/* Sin silueta cargada: un punto chico tocable. */}
                            {!hasShape && (
                              <button
                                type="button"
                                onClick={() => handleSelectUnit(unit)}
                                aria-pressed={cur}
                                aria-label={t(unitIsLand ? 'plano.lote' : 'plano.unidad', { nombre: unit.name })}
                                className="hit-44 pointer-events-auto w-3 h-3 rounded-full border-2 border-white shadow"
                                style={{ background: unitMarkColor(unit), transform: cur ? 'scale(1.3)' : undefined }}
                              />
                            )}
                            <span
                              className="text-[11px] font-bold leading-none text-white transition-transform duration-[260ms] ease-out"
                              style={{ textShadow: '0 1px 2px rgba(0,0,0,.65), 0 0 6px rgba(0,0,0,.35)', transform: cur ? 'scale(1.2)' : undefined }}
                            >
                              {unit.name}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </TransformComponent>

                </>
              )}
            </TransformWrapper>
            </div>
            </motion.div>
            </AnimatePresence>
          ) : (
            <div className="text-gray-400 text-sm">{t('plano.noDisponible')}</div>
          )}
          {waitingPlan && (
            <span className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 px-3 py-1.5 rounded-full bg-white/95 shadow-sm text-[11px] font-medium text-gray-500">
              {t('plano.cargando')}
            </span>
          )}
        </div>
        </div>

        {/* Mobile: el piso y sus estados en una sola línea (la leyenda en
            una fila aparte le quitaba alto al plano). Solo los estados con
            unidades, para que entre. */}
        {(unitsOnFloor.length > 0 || floorAmenities.length > 0 || floorSpots.length > 0) && (
          <div className="wide:hidden flex-none flex items-center gap-3 px-4 pt-2.5 pb-3">
            {/* Tocar el piso abre la lista de pisos (único selector en mobile). */}
            <button
              type="button"
              onClick={() => setMobileView('pisos')}
              aria-label={t('plano.piso.cambiar', { piso: floorLabel })}
              className="hit-44 shrink-0 flex items-center gap-1 text-[16px] font-bold text-gray-900 whitespace-nowrap"
            >
              {floorLabel}{pisoDeCocheras ? sufijoPiso : ''}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
            </button>
            {showStatus && (unitsOnFloor.length > 0 || floorSpots.length > 0) ? (
              <span className="flex-1 min-w-0 flex items-center gap-2.5 overflow-hidden text-[12.5px] text-[#3C4043] whitespace-nowrap">
                {(['available', 'reserved', 'sold'] as const).map(st => {
                  const n = unitsOnFloor.length > 0
                    ? unitsOnFloor.filter(u => u.status === st).length
                    : floorSpots.filter(sp => sp.unit.status === st).length;
                  if (n === 0 && st !== 'available') return null;
                  const leyenda = t(STATUS_LEGEND_KEY[st], { count: n });
                  return (
                    <span key={st} className="flex items-center gap-1.5">
                      <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ background: getStatusColor(st) }} />
                      <span><b className="text-gray-900 tabular-nums">{n}</b> {leyenda}</span>
                    </span>
                  );
                })}
                {(['comercial', 'cochera'] as const).map(cat => {
                  if (!unitsOnFloor.some(u => unitCategory(u) === cat)) return null;
                  return (
                    <span key={cat} className="flex items-center gap-1.5">
                      <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ background: CATEGORY_COLOR[cat] }} />
                      {t(CATEGORY_LEGEND_KEY[cat])}
                    </span>
                  );
                })}
              </span>
            ) : (
              <span className="flex-1 min-w-0 truncate text-[13px] text-[#5F6368]">{floorSummary}</span>
            )}
            {unitsOnFloor.length > 0 && (
              <TransitionLink
                href={`${basePath}/unidades`}
                className="hit-44 text-[13px] font-semibold text-gray-900 underline underline-offset-2 whitespace-nowrap"
              >
                {t('plano.verLista')}
              </TransitionLink>
            )}
          </div>
        )}

        {(unitsOnFloor.length > 0 || floorAmenities.length > 0 || floorSpots.length > 0) && (
          <div className="hidden wide:block absolute bottom-0 inset-x-0 z-10 border-t border-gray-100 bg-white/97 backdrop-blur-sm px-3.5 pt-2.5 pb-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-[12.5px] font-semibold text-gray-900">
                {floorLabel}
                {sufijoPiso}
              </span>
              <span className="text-[11.5px] text-gray-400">{floorSummary}</span>
            </div>
            {unitsOnFloor.length === 0 && floorAmenities.length === 0 ? (
              showStatus && (
                <div className="flex gap-4 flex-wrap mt-2.5">
                  {parkingLegend.map(g => (
                    <div key={g.label} className="flex items-center gap-[7px]">
                      <span className="w-3 h-3 rounded-[3px] border-[1.5px]" style={{ background: `${g.color}2e`, borderColor: `${g.color}a6` }} />
                      <span className="text-[11.5px] font-medium text-gray-700">{g.label}</span>
                      <span className="text-[11.5px] font-semibold text-gray-900">{g.n}</span>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <div className="flex gap-2 overflow-x-auto mt-2 pb-0.5">
                {unitsOnFloor.map(u => {
                  const cur = selectedUnit?.id === u.id;
                  return (
                    <button
                      key={u.id}
                      onClick={() => handleSelectUnit(u)}
                      style={{ opacity: passesFilter(u) ? 1 : 0.42 }}
                      aria-pressed={cur}
                      className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-[11px] transition-colors ${cur ? 'bg-white border-2 border-gray-900' : 'bg-white border border-gray-200 m-px'}`}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: getStatusColor(u.status) }} />
                      <div className="text-left">
                        <div className="flex items-baseline gap-2">
                          <span className="text-[12.5px] font-semibold text-gray-900 whitespace-nowrap">{u.name}</span>
                          {!unitIsLand && <span className="text-xs text-gray-500 whitespace-nowrap">{t('plano.dormM2', { dorm: u.bedrooms, m2: u.totalArea })}</span>}
                        </div>
                        {showPrice && (
                          <div className="text-[11.5px] font-semibold text-gray-700 mt-0.5 whitespace-nowrap">
                            {u.price ? formatPrice(u.price, u.currency, locale) : t('plano.consultarPrecio')}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
                {floorAmenities.map(a => {
                  const cur = selectedAmenity?.id === a.id;
                  return (
                    <button
                      key={a.id}
                      onClick={() => selectOther('amenity', a.id, activeFloor)}
                      className="shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-[11px] border transition-colors"
                      style={{ background: cur ? '#f7f3ee' : '#fff', borderColor: cur ? AMENITY_COLOR : 'rgb(229 231 235)' }}
                    >
                      <AmenityMarkerIcon size={9} />
                      <div className="text-left">
                        <div className="flex items-baseline gap-2">
                          <span className="text-[12.5px] font-semibold text-gray-900 whitespace-nowrap">{a.name}</span>
                          {a.specs?.[0] && <span className="text-xs text-gray-500 whitespace-nowrap">{a.specs[0].value}</span>}
                        </div>
                        <div className="text-[11.5px] font-semibold mt-0.5 whitespace-nowrap" style={{ color: AMENITY_TEXT }}>{t('plano.amenityUsoComun')}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Selector de piso vertical (solo desktop) ─────────────── */}
      {floorNumbers.length > 1 && (
        <div className="hidden wide:flex order-3 w-14 flex-shrink-0 flex-col items-center gap-1.5 py-3.5 bg-white border-l border-gray-100 overflow-y-auto">
          <p className="text-[8.5px] font-semibold tracking-[0.12em] text-gray-300 pb-1">{t('plano.piso.titulo')}</p>
          {floorNumbers.map(num => {
            const fl = building.floors.find(f => f.number === num);
            const kind = fl?.floorKind;
            const special = !!kind && kind !== 'units';
            const fu = getUnitsByBuildingAndFloor(allUnits, building.id, num);
            const fa = fu.filter(u => u.status === 'available');
            const fam = placedAmenities.filter(a => a.floorId === fl?.id);
            const active = requestedFloor === num;
            const soldOut = showStatus && !special && fu.length > 0 && fa.length === 0;
            const title = [
              fl ? floorName(fl, locale) : t('plano.piso.n', { n: num }),
              special ? floorKindLabel(kind!, locale) : showStatus && fu.length ? (fa.length ? t('plano.nDisponibles', { n: fa.length }) : t('plano.agotadoMinuscula')) : '',
              fam.map(a => a.name).join(', '),
            ].filter(Boolean).join(' · ');
            const etiquetaEspecial = special ? (kind === 'parking' ? t('plano.cocherasTitulo') : floorKindLabel(kind!, locale)).toUpperCase() : '';
            return (
              <button
                key={num}
                onClick={() => goToFloor(num)}
                title={title}
                className="w-14 py-1 rounded-xl flex flex-col items-center gap-1 transition-colors hover:bg-gray-50"
                style={{ background: active ? '#1b1e1c' : 'transparent', opacity: onlyAvailable && soldOut ? 0.4 : 1 }}
              >
                <span className={`text-sm ${active ? 'font-semibold text-white' : soldOut ? 'font-medium text-gray-300' : 'font-medium text-gray-700'}`}>
                  {pisoCorto(num, t)}
                </span>
                {((showStatus && fu.length > 0) || fam.length > 0) && (
                  <span className="flex gap-0.5 flex-wrap justify-center max-w-[48px]">
                    {showStatus && fu.slice(0, 4).map(u => (
                      <span
                        key={u.id}
                        onClick={e => { e.stopPropagation(); setRequestedFloor(num); handleSelectUnit(u); }}
                        title={`${u.name} · ${getStatusLabel(u.status, locale)}`}
                        className="w-[7px] h-[7px] rounded-[2px] cursor-pointer"
                        style={{
                          background: getStatusColor(u.status),
                          opacity: passesFilter(u) ? 1 : 0.3,
                          boxShadow: selectedUnit?.id === u.id ? `0 0 0 1.5px ${active ? '#1b1e1c' : '#fff'}, 0 0 0 2.5px ${getStatusColor(u.status)}` : 'none',
                        }}
                      />
                    ))}
                    {fam.slice(0, 3).map(a => {
                      const c = active ? '#d9cdbf' : AMENITY_COLOR;
                      return (
                        <span
                          key={a.id}
                          onClick={e => { e.stopPropagation(); handleSelectAmenity(a); }}
                          title={`${a.name} · ${t('plano.amenity')}`}
                          className="w-[7px] h-[7px] rounded-[2px] cursor-pointer"
                          style={{ background: selectedAmenity?.id === a.id ? c : 'transparent', boxShadow: `inset 0 0 0 1.5px ${c}` }}
                        />
                      );
                    })}
                  </span>
                )}
                {special && (
                  <span className="text-[7.5px] font-semibold tracking-[0.06em] whitespace-nowrap" style={{ color: active ? 'rgba(255,255,255,.75)' : '#b3b3ab' }}>
                    {etiquetaEspecial}
                  </span>
                )}
              </button>
            );
          })}
          {showStatus && (
            <div className="mt-1 pt-2 border-t border-gray-100 w-full flex flex-col items-center gap-0.5">
              <span className="text-sm font-semibold text-emerald-600">{availableInBuilding.length}</span>
              <span className="text-[8px] font-medium tracking-[0.08em] text-gray-400 text-center">{t('plano.leyenda.libres')}</span>
            </div>
          )}
          {placedAmenities.length > 0 && (
            <div className="flex flex-col gap-[5px] mt-2 w-full px-1.5">
              {showStatus && (
                <span className="flex items-center gap-[5px]"><span className="w-[7px] h-[7px] rounded-[2px] bg-green-500" /><span className="text-[7.5px] font-medium text-gray-400">{t('plano.leyenda.unidad')}</span></span>
              )}
              <span className="flex items-center gap-[5px]"><span className="w-[7px] h-[7px] rounded-[2px]" style={{ boxShadow: `inset 0 0 0 1.5px ${AMENITY_COLOR}` }} /><span className="text-[7.5px] font-medium text-gray-400">{t('plano.amenity')}</span></span>
            </div>
          )}
        </div>
      )}

      {/* ── Mobile: lo elegido, fijo abajo; tocándolo sube el detalle. ── */}
      {mobileSummary && (
        <div className="order-4 wide:hidden flex-none">
          <MobileSelectionCard
            summary={mobileSummary}
            selectionKey={selectedUnit?.id ?? selOther?.id ?? ''}
            actions={mobileActions}
            onExpand={() => setSheetOpen(true)}
          />
        </div>
      )}
      <UnitSheet
        open={sheetOpen && !!mobileSummary}
        onClose={() => setSheetOpen(false)}
        label={selectionTitle ?? ''}
        contentKey={selectedUnit?.id ?? selOther?.id ?? ''}
        handleOverContent={!!selectedUnit}
      >
        {selectedUnit && mobileSummary ? (
          <MobileUnitDetail
            summary={{ ...mobileSummary, subtitle: [unitTypeLabel(selectedUnit), floorLabel, building.name].filter(Boolean).join(' · ') }}
            photos={mobilePhotos}
            specs={mobileSpecs}
            actions={mobileActions}
            onClose={() => setSheetOpen(false)}
            onShare={handleShare}
          >
            {!unitIsLand && (
              <IncludesBlock
                unit={selectedUnit}
                canGoSpot={floorId => floorNumberById(floorId) !== undefined}
                onGoSpot={i => { setSheetOpen(false); handleGoUnitSpot(selectedUnit, i); }}
                amenityCount={buildingAmenityCount}
                amenityWhere={amenityWhere}
                onGoAmenities={
                  mainAmenityFloorNumber !== undefined
                    ? () => { setSheetOpen(false); goToFloor(mainAmenityFloorNumber); }
                    : buildingAmenityCount > 0 ? () => handleEnterUnitTab('amenities') : undefined
                }
              />
            )}
            {pointsOfInterest.length > 0 && (
              <button
                onClick={() => handleEnterUnitTab('ubicacion')}
                className="h-11 flex items-center justify-center rounded-xl border border-[#DADDE1] text-[13px] font-semibold text-gray-900"
              >
                {t('plano.ubicacionAlrededores')}
              </button>
            )}
            {nextAvailableUnit && nextAvailableLabel && (
              <NextAvailableCard caption={t('plano.siguienteDisponible')} label={nextAvailableLabel} onClick={handleGoNextAvailable} />
            )}
          </MobileUnitDetail>
        ) : (
          panelContent
        )}
      </UnitSheet>

      {showLeads && (
        <LeadCaptureModal
          isOpen={contactModal.isOpen}
          onClose={contactModal.close}
          unit={selectedUnit}
          projectSlug={projectSlug}
          defaultMethod={contactModal.method}
        />
      )}
    </div>
  );
}

// ── Compás decorativo — no rota según ningún dato real (el norte del
// plano no tiene un ángulo cargado en ningún lado), solo referencia visual. ──
// Va dentro de la barra de controles; no es un botón porque no hace nada.
function CompassBadge() {
  return (
    <span className="w-11 h-full flex items-center justify-center" aria-hidden="true">
      <svg width="28" height="28" viewBox="0 0 40 40" className="shrink-0">
        <circle cx="20" cy="20" r="16" fill="none" stroke="rgba(27,30,28,.35)" strokeWidth={1.2} />
        <path d="M20 7l4 9-4-2.6L16 16z" fill="#1b1e1c" />
        <text x="20" y="33" textAnchor="middle" fontFamily="var(--font-montserrat), system-ui, sans-serif" fontSize="8" fontWeight="600" fill="#5c6660">N</text>
      </svg>
    </span>
  );
}

// ── Unit dot marker ─────────────────────────────────────────────
// Color por defecto del pin: por estado de venta si el tipo de proyecto
// lo usa; si no (portfolio/showcase), un verde neutro de marca en vez de
// un semáforo de disponibilidad que no tiene sentido para ese proyecto.
const NEUTRAL_DOT_COLOR = '#4c5f54';

function UnitDotMarker({
  dot, unit, isSelected, onSelect, showStatus, dimmed, isHovered, onHoverChange, unitIsLand, enter,
}: {
  dot: { x: number; y: number; color?: string; style?: 'pill' | 'dot' };
  unit: Unit;
  isSelected: boolean;
  onSelect: (unit: Unit) => void;
  showStatus: boolean;
  dimmed: boolean;
  isHovered: boolean;
  onHoverChange: (hovered: boolean) => void;
  unitIsLand: boolean;
  /** Atajo para entrar a la unidad desde la propia etiqueta (solo la elegida). */
  enter?: { label: string; onClick: () => void };
}) {
  const t = useT();
  const color = dot.color || (showStatus ? getStatusColor(unit.status) : NEUTRAL_DOT_COLOR);
  const esPunto = dot.style === 'dot';
  // La etiqueta se expande — en vez de mostrar una tarjeta blanca aparte —
  // así hover/selección apuntan siempre al mismo elemento, sin ambigüedad
  // sobre a qué unidad pertenece la info.
  const expanded = !esPunto && (isSelected || isHovered);
  const hoverProps = {
    onMouseEnter: () => onHoverChange(true),
    onMouseLeave: () => onHoverChange(false),
    onFocus: () => onHoverChange(true),
    onBlur: () => onHoverChange(false),
  };
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, scale: 0 },
        visible: { opacity: dimmed && !isSelected ? 0.35 : 1, scale: 1, transition: { type: 'spring', stiffness: 300, damping: 20 } }
      }}
      // La seleccionada encima de todas: al expandirse tapaba (y le robaba
      // los toques) a las vecinas, que quedaban arriba por orden del DOM.
      className={`absolute pointer-events-auto ${isSelected ? 'z-30' : expanded ? 'z-20' : 'z-10'}`}
      style={{ left: `${dot.x}%`, top: `${dot.y}%`, transform: 'translate(-50%, -50%)' }}
    >
      {esPunto ? (
        <>
          <button type="button" className="block" onClick={() => onSelect(unit)} {...hoverProps} aria-label={t('plano.seleccionar', { nombre: unit.name })}>
            <div
              className={`w-4 h-4 rounded-full shadow-lg transition-all duration-200 border-2 border-white ${isSelected ? 'scale-125' : 'hover:scale-110'}`}
              style={{ backgroundColor: color }}
            />
          </button>
          {/* Con punto no hay etiqueta que agrandar: la tarjeta sale abajo. */}
          <AnimatePresence>
            {isSelected && enter && (
              <motion.div
                key="card"
                initial={{ opacity: 0, y: -4, x: '-50%' }}
                animate={{ opacity: 1, y: 0, x: '-50%' }}
                exit={{ opacity: 0, y: -4, x: '-50%' }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="absolute top-full left-1/2 mt-2"
              >
                <SelectedUnitCard unit={unit} color={color} unitIsLand={unitIsLand} enter={enter} />
              </motion.div>
            )}
          </AnimatePresence>
        </>
      ) : (
        // Selección ≠ disponibilidad: el pin elegido va oscuro y el resto
        // blanco; el estado (o el color cargado a mano) es solo el punto.
        // La elegida suma abajo la franja para ingresar: una sola pieza.
        <motion.div
          layout
          transition={{ type: 'spring', stiffness: 350, damping: 28 }}
          className={`flex flex-col items-stretch rounded-2xl overflow-hidden transition-colors ${
            isSelected
              ? 'bg-[#1b1e1c] text-white border-2 border-white shadow-[0_6px_20px_rgba(0,0,0,.3)]'
              : 'bg-white text-gray-900 border-2 border-white shadow-lg'
          }`}
        >
          <button
            type="button"
            className="flex flex-col items-center"
            onClick={() => onSelect(unit)}
            {...hoverProps}
            aria-label={t('plano.seleccionar', { nombre: unit.name })}
          >
            <motion.span layout="position" className="flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-bold whitespace-nowrap">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
              {unit.name}
            </motion.span>
            <AnimatePresence initial={false}>
              {expanded && (
                <motion.span
                  key="details"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className={`block px-2.5 pb-1.5 text-[10.5px] font-medium whitespace-nowrap ${isSelected ? 'text-white/85' : 'text-gray-600'}`}
                >
                  {!unitIsLand && unit.modelName ? `${unit.modelName} · ` : ''}{unit.totalArea}m²
                </motion.span>
              )}
            </AnimatePresence>
          </button>
          <AnimatePresence initial={false}>
            {isSelected && enter && <EnterStrip key="enter" label={enter.label} onClick={enter.onClick} />}
          </AnimatePresence>
        </motion.div>
      )}
    </motion.div>
  );
}

/** Franja inferior de la etiqueta elegida: entra a la unidad sin ir hasta
 *  el botón del panel lateral. */
function EnterStrip({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      onClick={e => { e.stopPropagation(); onClick(); }}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="group/enter block w-full overflow-hidden bg-[var(--theme-accent-strong)] text-[var(--theme-text-on-accent-strong)] transition-[filter] hover:brightness-110"
    >
      <span className="flex items-center justify-center gap-1 px-3 py-[7px] text-[11.5px] font-semibold whitespace-nowrap">
        {label}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true" className="transition-transform group-hover/enter:translate-x-0.5"><path d="M9 6l6 6-6 6" /></svg>
      </span>
    </motion.button>
  );
}

/** La etiqueta de la unidad elegida, ya agrandada, para cuando no hay pin
 *  que agrandar (pin tipo punto, sin pin o etiquetas apagadas). */
function SelectedUnitCard({ unit, color, unitIsLand, enter }: {
  unit: Unit;
  color: string;
  unitIsLand: boolean;
  enter: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex flex-col items-stretch rounded-2xl overflow-hidden bg-[#1b1e1c] text-white border-2 border-white shadow-[0_6px_20px_rgba(0,0,0,.3)]">
      <span className="flex items-center justify-center gap-1.5 px-2.5 pt-1 text-[11.5px] font-bold whitespace-nowrap">
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
        {unit.name}
      </span>
      <span className="block text-center px-2.5 pb-1.5 text-[10.5px] font-medium whitespace-nowrap text-white/85">
        {!unitIsLand && unit.modelName ? `${unit.modelName} · ` : ''}{unit.totalArea}m²
      </span>
      <EnterStrip label={enter.label} onClick={enter.onClick} />
    </div>
  );
}

// ── Íconos de las características (los de la propuesta, a 15 px) ──
type FeatureIcon = 'area' | 'bed' | 'bath' | 'garage' | 'orientation' | 'lot' | 'balcony' | 'external' | 'extra';
const featureSvg = (d: React.ReactNode) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);
const FEATURE_ICONS: Record<FeatureIcon, React.ReactNode> = {
  area: featureSvg(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />),
  bed: featureSvg(<path d="M3 18v-7h18v7M3 14h18M6 11V7h12v4" />),
  bath: featureSvg(<path d="M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM6 12V5a2 2 0 0 1 4 0" />),
  garage: featureSvg(<path d="M5 16h14M6 16l1.5-5h9L18 16M7 16v2M17 16v2" />),
  orientation: featureSvg(<><circle cx="12" cy="12" r="9" /><path d="M14.5 9.5l-1.5 4-4 1.5 1.5-4z" /></>),
  lot: featureSvg(<path d="M3 20h18M5 20V9l7-5 7 5v11" />),
  balcony: featureSvg(<path d="M4 20h16M5 20v-6h14v6M9 14v6M15 14v6M8 14V5h8v9" />),
  external: featureSvg(<path d="M12 21v-6M8 15h8l-4-11zM4 21h16" />),
  extra: featureSvg(<path d="M4 20h16M6 20V8h5v12M13 20V4h5v16" />),
};

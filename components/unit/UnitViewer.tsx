'use client';

import VistaTab from '@/components/unit/tabs/VistaTab';
import type { UnitView } from '@/lib/floor-views';
import DownloadFichaButton from '@/components/unit/DownloadFichaButton';
import { useState, useEffect, useCallback, useMemo, useSyncExternalStore, startTransition } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTransitionRouter } from '@/components/ui/TransitionUtils';
import { useProjectBasePath } from '@/lib/project-base-path-context';
import Breadcrumbs from '@/components/ui/Breadcrumbs';
import Image from 'next/image';
import MortgageCalculatorModal from '@/components/ui/MortgageCalculatorModal';
import { useCalculatorSettings } from '@/hooks/useCalculatorSettings';
import { showUnitCalculator } from '@/lib/financing';
import { m as motion, AnimatePresence } from 'framer-motion';
import type { Unit, UnitViewTab, Room, Amenity, PointOfInterest } from '@/types';
import type { ProjectTypeConfig } from '@/lib/project-types';
import { getStatusColor, getStatusLabel, formatPrice, hasRoomProgram, allProgramRooms, roomKindLabel, unitIsDwelling, unitCategory, unitCategoryLabel, cocheraLabel, unitConditionLabel, drawnParkingSpots, unitGalleryImages } from '@/lib/units';
import { useLocale, useT } from '@/lib/i18n/client';
import type { ClaveMensaje } from '@/lib/i18n/t';
import { etiquetaCatalogo } from '@/lib/i18n/catalogo';
import { orientacionTexto } from './orientacion';
import { getSunAzimuths } from '@/lib/sun-position';
import LeadCaptureModal from '@/components/ui/LeadCaptureModal';
import { shimmerDataUrl } from '@/lib/imagePlaceholder';
import { useContactModal } from '@/hooks/useContactModal';
import { useProjectContacto } from '@/lib/project-contacto-context';
import ShareMenu from '@/components/ui/ShareMenu';
import EyeIcon from '@/components/ui/icons/EyeIcon';
import ImageLightbox from './ImageLightbox';
import CompareView from './CompareView';
import Planta3DTab from './tabs/Planta3DTab';
import Tour360Tab from './tabs/Tour360Tab';
import PlanoTab from './tabs/PlanoTab';
import GaleriaTab from './tabs/GaleriaTab';
import AmenitiesTab from './tabs/AmenitiesTab';
import UbicacionTab from './tabs/UbicacionTab';
import BimUnifiedViewer from '@/components/bim/BimUnifiedViewer';
import { WIDE_QUERY } from '@/components/floorplan/UnitSheet';
import { useCurrentUrl } from '@/hooks/useCurrentUrl';
import UnitMobileView, { type MobileMediaTab } from './UnitMobileView';
import { useUnitViewTracking } from '@/hooks/useUnitViewTracking';

// Pantalla ancha (escritorio/tablet) — el mismo corte que el visor de
// plantas. Debajo, la ficha es UnitMobileView en vez del visor completo.
const subscribeWide = (cb: () => void) => {
  const mql = window.matchMedia(WIDE_QUERY);
  mql.addEventListener('change', cb);
  return () => mql.removeEventListener('change', cb);
};
const getWide = () => window.matchMedia(WIDE_QUERY).matches;
const MOBILE_MEDIA: MobileMediaTab[] = ['plano', 'planta3d', 'tour360', 'vista', 'galeria'];

interface UnitViewerProps {
  unit: Unit;
  allUnits: Unit[];
  projectSlug: string;
  projectName: string;
  buildingId: string;
  buildingName: string;
  floorNumber: number;
  /** plan_image del piso de la unidad — alimenta el mini mapa "Ubicación en planta". */
  floorPlanImage?: string;
  /** Vista desde el piso (lib/floor-views pickUnitView); null/ausente = sin pestaña Vista. */
  floorView?: UnitView | null;
  amenities?: Amenity[];
  pointsOfInterest?: PointOfInterest[];
  projectLocation?: string;
  projectLatitude?: number;
  projectLongitude?: number;
  /** Tab con el que arranca el visor — ej. al entrar desde el botón "Amenities"/"Ubicación" del plano de piso */
  initialTab?: UnitViewTab;
  typeConfig: ProjectTypeConfig;
  /** Listado filtrado del que vino el usuario, para poder volver a él. Ausente si llegó por un link directo. */
  backHref?: string;
  bimModel?: import('@/types').BimModel;
}

// Las imágenes de Next con placeholder borroso (constante: así no es un texto suelto en el JSX).
const BLUR = 'blur' as const;

const TABS: { id: UnitViewTab; labelKey: ClaveMensaje; icon: React.ReactNode }[] = [
  {
    id: 'planta3d',
    labelKey: 'unidad.tab.planta3d',
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.429 9.75L2.25 12l4.179 2.25m0-4.5l5.571 3 5.571-3m-11.142 0L2.25 7.5 12 2.25l9.75 5.25-4.179 2.25m0 0L21.75 12l-4.179 2.25m0 0l4.179 2.25L12 21.75 2.25 16.5l4.179-2.25m11.142-8.25L12 13.5" />
      </svg>
    ),
  },
  {
    id: 'tour360',
    labelKey: 'unidad.tab.tour360',
    icon: <EyeIcon />,
  },
  {
    id: 'plano',
    labelKey: 'unidad.tab.planos',
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 6.75V15m6-6v8.25m.503 3.498l4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 00-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0z" />
      </svg>
    ),
  },
  {
    id: 'galeria' as const,
    labelKey: 'unidad.tab.galeria',
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
      </svg>
    ),
  },
  {
    id: 'vista',
    labelKey: 'unidad.tab.vista',
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 20.25h18M5.25 20.25V9.75L12 4.5l6.75 5.25v10.5M9.75 20.25v-4.5h4.5v4.5M9 11.25h6" />
      </svg>
    ),
  },
];

export default function UnitViewer({
  unit,
  allUnits,
  projectSlug,
  projectName,
  buildingId,
  buildingName,
  floorNumber,
  floorPlanImage,
  floorView,
  amenities = [],
  pointsOfInterest = [],
  projectLocation = '',
  projectLatitude,
  projectLongitude,
  initialTab,
  typeConfig,
  backHref,
  bimModel,
}: UnitViewerProps) {
  // No hay display de precio en este visor (solo el CTA "Consultar
  // precio", gateado por showLeads) — showPrice no aplica acá.
  const { showStatus, showLeads, hasUnitStep, hasFloorStep, unitIsLand } = typeConfig;
  const t = useT();
  const { locale } = useLocale();
  // Calculadora: con precio real y, en un lote, solo si hay planes de pago cargados.
  const calcSettings = useCalculatorSettings(projectSlug);
  const showCalculator = showUnitCalculator({
    showCalculator: typeConfig.showCalculator,
    price: unit.price,
    unitIsLand,
    plansCount: calcSettings?.financingPlans.length ?? 0,
  });
  const router = useTransitionRouter();
  const basePath = useProjectBasePath();
  const searchParams = useSearchParams();
  useUnitViewTracking(unit.dbId);
  const isWide = useSyncExternalStore(subscribeWide, getWide, () => true);
  const initialCompareUnitId = searchParams.get('compare');

  const hasTour = !!(unit.tourImageUrl || unit.tourData);
  // Un local / cochera no tiene programa de ambientes: sin esto, el plano
  // abría en "Ambientes" y tocar uno llevaba a una ficha lateral que no existe.
  const hasRooms = unitIsDwelling(unit) && ((!!unit.rooms && unit.rooms.length > 0) || !!unit.levels?.some(l => l.rooms.length > 0));
  // Dúplex/casa con el plano de cada planta cargado (paso "Plantas" del
  // admin) pero sin ambientes delimitados: igual se muestran esos planos.
  const hasPlantaPlans = !!unit.roomPlanImage || !!unit.levels?.some(l => !!l.planImage);
  // Cochera marcada sobre el plano del piso de cocheras — se ve como una
  // vista más adentro del tab "Planos".
  const hasParking = drawnParkingSpots(unit.parkingSpots).length > 0;

  // Solo se muestran los tabs con contenido cargado — así un visitante no
  // clickea "360°" o "Planos" para encontrar una pantalla vacía. Los tabs
  // Amenities/Ubicación ya seguían este criterio; acá se unifica para los
  // 4 tabs de la unidad.
  const galleryImages = useMemo(() => unitGalleryImages(unit), [unit]);
  const tabHasContent: Record<UnitViewTab, boolean> = {
    planta3d: !!unit.floorPlan3dUrl || !!unit.levels?.some(l => l.plan3dImage) || (!!bimModel && (!!bimModel.geometryUrl || bimModel.galleryImages.length > 0)),
    tour360: hasTour,
    plano: hasRooms || hasPlantaPlans || !!unit.roomPlanImage || !!unit.technicalPlanUrl || !!unit.plan3dUrl
      || !!unit.levels?.some(l => l.planImage) || hasParking,
    galeria: galleryImages.length > 0,
    vista: !!floorView,
    amenities: amenities.some(a => !a.buildingId || a.buildingId === buildingId),
    ubicacion: pointsOfInterest.length > 0,
  };
  const visibleTabs = TABS.filter(tab => tabHasContent[tab.id]);
  const firstTab = visibleTabs[0]?.id;

  // Comparar necesita al menos otra unidad — una casa (o un proyecto con
  // una sola unidad cargada) no tiene con qué.
  // Un lote no tiene ambientes/tipología que comparar entre sí — el
  // comparador queda para viviendas (deptos/casas/dúplex).
  const canCompare = !unitIsLand && allUnits.length > 1;

  // Tab inicial: el pedido por URL si tiene contenido, si no el primero
  // disponible. El deep-link a comparar arranca en 360° si existe.
  const startTab: UnitViewTab | undefined =
    (canCompare && initialCompareUnitId && tabHasContent.tour360) ? 'tour360'
    : (initialTab && tabHasContent[initialTab]) ? initialTab
    : firstTab;

  const [activeTab, setActiveTab] = useState<UnitViewTab>(startTab ?? 'planta3d');
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  // Mobile: vista elegida de la imagen grande (null = la de arranque).
  const [mobileMedia, setMobileMedia] = useState<MobileMediaTab | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [comparing, setComparing] = useState(canCompare && !!initialCompareUnitId);
  const sunAzimuths = projectLatitude != null ? getSunAzimuths(projectLatitude) : null;
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  // Dónde estaba la foto tocada al abrir un lightbox (uno por vez): la foto
  // grande sale desde ahí y vuelve ahí al cerrar.
  const [lightboxOrigin, setLightboxOrigin] = useState<DOMRect | null>(null);
  // Programa de ambientes con detalle (tipo, m², características, foto) —
  // cuando está cargado, reemplaza a la lista plana "N Dormitorios / N
  // Baños". Agrupado por planta (planta baja + niveles extra).
  // Un local comercial / cochera no tiene dormitorios, baños ni programa de
  // ambientes — como el lote, se esconden esos datos.
  const isDwelling = unitIsDwelling(unit);
  const showDwellingData = !unitIsLand && isDwelling;
  const showRoomProgram = isDwelling && hasRoomProgram(allProgramRooms(unit.rooms, unit.levels));
  // Ambientes delimitados con polígono pero sin "Tipo" asignado (los que
  // vienen del delimitador viejo — ver lib/units.ts) igual se listan acá:
  // sin esto, un ambiente dibujado y nombrado en el plano pero nunca
  // tipificado en el admin desaparecía de la sidebar sin dejar rastro,
  // aunque siga siendo clickeable en el plano.
  // Idem un ambiente con fotos pero sin dibujar (edificio sin plano de
  // ambientes todavía): las fotos se cargaron para verse.
  const isRoomDrawn = (r: Room) => !!r.polygon && r.polygon.length >= 3;
  const isRoomListed = (r: Room) => !!r.kind || isRoomDrawn(r) || !!r.imageUrl || !!r.images?.length;
  const roomFloors = [
    { label: t('unidad.plantaBaja'), rooms: (unit.rooms ?? []).filter(isRoomListed) },
    ...(unit.levels ?? []).map(l => ({ label: l.label, rooms: (l.rooms ?? []).filter(isRoomListed) })),
  ].filter(g => g.rooms.length > 0);
  const showRoomList = isDwelling && (showRoomProgram || roomFloors.length > 0);
  // Vista con la que arranca el tab "Planos": ambientes si los hay; si no
  // hay ambientes ni planos 3D/técnico pero sí cochera marcada, la cochera
  // (si no, el selector abriría en una vista vacía).
  const [planView, setPlanView] = useState<'3d' | '2d' | 'ambientes' | 'cochera'>(
    hasRooms || hasPlantaPlans ? 'ambientes'
    : unit.plan3dUrl ? '3d'
    : unit.technicalPlanUrl ? '2d'
    : hasParking ? 'cochera'
    : 'ambientes'
  );
  const [focusNodeId, setFocusNodeId] = useState<string | undefined>(undefined);
  // Programa de ambientes de la sidebar — fila expandible + lightbox de fotos.
  const [expandedRoomId, setExpandedRoomId] = useState<string | null>(null);
  // La sidebar separa "Datos" (instalaciones + comodidades) de "Ambientes"
  // en vez de apilar todo en una sola columna larga.
  const [sidebarSection, setSidebarSection] = useState<'datos' | 'ambientes'>('datos');
  const showDatos = !showRoomList || sidebarSection === 'datos';
  const showAmbientes = showRoomList && sidebarSection === 'ambientes';
  const [planFocusRoomId, setPlanFocusRoomId] = useState<string | undefined>(undefined);
  const [roomLightboxOpen, setRoomLightboxOpen] = useState(false);
  const [roomLightboxIndex, setRoomLightboxIndex] = useState(0);
  // Fotos del ambiente cuya foto grande se abrió — solo las de ESE ambiente,
  // no las de todos.
  const [roomLightboxImages, setRoomLightboxImages] = useState<string[]>([]);
  // En mobile la sidebar con la ficha del ambiente no existe (es hidden) —
  // al tocar un ambiente en el plano se abre este modal con su info.
  const [planRoomModal, setPlanRoomModal] = useState<Room | null>(null);
  // Amenity detail state (inline tab)
  const [activeAmenity, setActiveAmenity] = useState<Amenity | null>(null);
  const [amenityImageIndex, setAmenityImageIndex] = useState(0);
  const [amenityViewMode, setAmenityViewMode] = useState<'fotos' | '360'>('fotos');
  const [amenitiesListOpen, setAmenitiesListOpen] = useState(true);
  const [amenityLightboxOpen, setAmenityLightboxOpen] = useState(false);

  const contactModal = useContactModal();
  // Sin bot de WhatsApp conectado al proyecto no se ofrece WhatsApp.
  const whatsappNumber = useProjectContacto().whatsapp;

  // Amenities relevant to this building
  const relevantAmenities = useMemo(
    () => amenities.filter(a => !a.buildingId || a.buildingId === buildingId),
    [amenities, buildingId]
  );

  // Apagar el comparador al salir de 360° — ajustado durante el render
  // comparando contra el tab anterior, en vez de en un efecto.
  const [prevActiveTabForCompare, setPrevActiveTabForCompare] = useState(activeTab);
  if (activeTab !== prevActiveTabForCompare) {
    setPrevActiveTabForCompare(activeTab);
    if (activeTab !== 'tour360') setComparing(false);
  }

  useEffect(() => {
    if (activeTab === 'amenities' && !activeAmenity && relevantAmenities.length > 0) {
      startTransition(() => {
        setActiveAmenity(relevantAmenities[0]);
        setAmenityImageIndex(0);
        setAmenityViewMode('fotos');
      });
    }
  }, [activeTab, activeAmenity, relevantAmenities]);

  // Keyboard navigation for gallery and lightbox

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== 'galeria') return;
      
      if (e.key === 'ArrowRight') {
        if (lightboxOpen) {
          setLightboxIndex((i) => Math.min(i + 1, (galleryImages.length || 1) - 1));
        } else {
          setGalleryIndex((i) => Math.min(i + 1, (galleryImages.length || 1) - 1));
        }
      } else if (e.key === 'ArrowLeft') {
        if (lightboxOpen) {
          setLightboxIndex((i) => Math.max(i - 1, 0));
        } else {
          setGalleryIndex((i) => Math.max(i - 1, 0));
        }
      } else if (e.key === 'Escape') {
        if (lightboxOpen) setLightboxOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, lightboxOpen, galleryImages.length]);

  // Keyboard navigation for el lightbox de amenities
  useEffect(() => {
    if (!amenityLightboxOpen || !activeAmenity) return;
    const total = activeAmenity.images.length;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setAmenityImageIndex(i => (i + 1) % total);
      else if (e.key === 'ArrowLeft') setAmenityImageIndex(i => (i - 1 + total) % total);
      else if (e.key === 'Escape') setAmenityLightboxOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [amenityLightboxOpen, activeAmenity]);

  const shareText = hasUnitStep
    ? t('unidad.compartir.textoUnidad', { nombre: `${unit.name}${unit.modelName ? ` (${unit.modelName})` : ''}`, proyecto: projectSlug })
    : t('unidad.compartir.texto', { nombre: unit.name, proyecto: projectSlug });
  const shareUrl = useCurrentUrl();

  const handleSelectRoom = useCallback((room: Room) => {
    if (!room.tourNodeId) return;
    setFocusNodeId(room.tourNodeId);
    setActiveTab('tour360');
  }, [setFocusNodeId, setActiveTab]);

  // Fotos de UN ambiente: la principal + las adicionales que tenga.
  const roomPhotos = (room: Room) => [room.imageUrl, ...(room.images ?? [])].filter((u): u is string => !!u);
  const openRoomPhoto = (room: Room, rect?: DOMRect) => {
    setLightboxOrigin(rect ?? null);
    setRoomLightboxImages(roomPhotos(room));
    setRoomLightboxIndex(0);
    setRoomLightboxOpen(true);
  };
  const showRoomOnPlan = useCallback((room: Room) => {
    setPlanFocusRoomId(room.id);
    setPlanView('ambientes');
    setActiveTab('plano');
  }, [setPlanView, setActiveTab]);

  // Click sobre un ambiente en el plano:
  //  - desktop: despliega su ficha en la sidebar, resaltada y a la vista.
  //  - mobile: abre un modal con su info (la sidebar no existe en mobile).
  const openRoomFichaFromPlan = useCallback((room: Room) => {
    setSidebarSection('ambientes');
    setExpandedRoomId(room.id);
    setPlanFocusRoomId(room.id);
    setSidebarCollapsed(false);
    setPlanRoomModal(room);
    setTimeout(() => {
      document
        .getElementById(`room-row-${room.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 350);
  }, []);

  const statusColor = getStatusColor(unit.status);
  const statusLabel = getStatusLabel(unit.status, locale);
  const kindLabel = (room: Room) => roomKindLabel(room.kind ?? 'other', locale);
  const categoryLabel = unitCategoryLabel(unitCategory(unit), locale);
  const tabActive = (id: UnitViewTab) => activeTab === id;

  // Preload images
  const currentImg = lightboxOpen ? lightboxIndex : galleryIndex;
  const nextImgUrl = galleryImages[currentImg + 1];
  const prevImgUrl = galleryImages[currentImg - 1];

  // Modales y visores a pantalla completa — los mismos en las dos fichas.
  const overlays = (
    <>
        <ImageLightbox
          isOpen={lightboxOpen}
          images={galleryImages}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxOpen(false)}
          altPrefix={t('unidad.imagen')}
          originRect={lightboxOrigin}
        />

        <ImageLightbox
          isOpen={amenityLightboxOpen}
          images={activeAmenity?.images ?? []}
          index={amenityImageIndex}
          onIndexChange={setAmenityImageIndex}
          onClose={() => setAmenityLightboxOpen(false)}
          altPrefix={activeAmenity?.name ?? t('unidad.imagen')}
          originRect={lightboxOrigin}
        />

        <ImageLightbox
          isOpen={roomLightboxOpen}
          images={roomLightboxImages}
          index={roomLightboxIndex}
          onIndexChange={setRoomLightboxIndex}
          onClose={() => setRoomLightboxOpen(false)}
          altPrefix={t('unidad.ambiente')}
          originRect={lightboxOrigin}
        />


        {showLeads && (
          <LeadCaptureModal
            isOpen={contactModal.isOpen}
            onClose={contactModal.close}
            unit={unit}
            projectSlug={projectSlug}
            defaultMethod={contactModal.method}
          />
        )}

        {showCalculator && (
          <MortgageCalculatorModal
            isOpen={isCalculatorOpen}
            onClose={() => setIsCalculatorOpen(false)}
            unitPrice={unit.price ?? 0}
            currency={unit.currency}
            projectSlug={projectSlug}
            unit={unit}
          />
        )}
    </>
  );

  // ── Mobile: ficha en una página (ver UnitMobileView) ──
  if (!isWide) {
    // En mobile "3D" son solo los renders: el modelo BIM no se ofrece (en un
    // celular tarda mucho o no carga).
    const mobileHas: Record<MobileMediaTab, boolean> = {
      plano: tabHasContent.plano,
      planta3d: !!unit.floorPlan3dUrl || !!unit.levels?.some(l => l.plan3dImage),
      tour360: tabHasContent.tour360,
      galeria: tabHasContent.galeria,
      vista: tabHasContent.vista,
    };
    const mediaTabs = MOBILE_MEDIA.filter(mt => mobileHas[mt]);
    // Arranca en el orden del selector (Plano primero), salvo que la URL
    // pida una vista (?tab=tour360, comparador) que tenga contenido.
    const requested = (initialTab || initialCompareUnitId) && startTab && (MOBILE_MEDIA as UnitViewTab[]).includes(startTab)
      ? (startTab as MobileMediaTab) : null;
    const mediaTab: MobileMediaTab | null =
      (mobileMedia && mobileHas[mobileMedia] ? mobileMedia : null) ?? (requested && mobileHas[requested] ? requested : null) ?? mediaTabs[0] ?? null;
    const loteTitulo = t('unidad.titulo.lote', { nombre: unit.name });
    const unidadTitulo = t('unidad.titulo.unidad', { nombre: unit.name });
    const title = unitIsLand ? loteTitulo : hasUnitStep ? unidadTitulo : (buildingName || unit.name);
    const heading = unitIsLand
      ? loteTitulo
      : isDwelling ? (unit.modelName || unidadTitulo) : categoryLabel;
    const typeLabel = unitIsLand ? '' : isDwelling
      ? (unit.modelName || (unit.bedrooms === 0 ? t('unidad.monoambiente') : t('unidad.dormCorto', { n: unit.bedrooms })))
      : categoryLabel;
    const renderMedia = (mt: MobileMediaTab) =>
      mt === 'planta3d' ? <Planta3DTab key="planta3d" unit={unit} />
      : mt === 'tour360' ? (
        <Tour360Tab
          key="tour360"
          unit={unit}
          focusNodeId={focusNodeId}
          isFullscreen={isFullscreen}
          onFullscreenChange={setIsFullscreen}
          sunAzimuths={sunAzimuths}
        />
      )
      : mt === 'plano' ? (
        <PlanoTab
          key="plano"
          unit={unit}
          hasRooms={hasRooms} hasPlantaPlans={hasPlantaPlans}
          planView={planView}
          onPlanViewChange={setPlanView}
          onSelectRoom={openRoomFichaFromPlan}
          focusRoomId={planFocusRoomId}
          fill
        />
      )
      : mt === 'vista' && floorView ? <VistaTab key="vista" view={floorView} />
      : (
        <GaleriaTab
          key="galeria"
          images={galleryImages}
          activeIndex={galleryIndex}
          onIndexChange={setGalleryIndex}
          onOpenLightbox={(index, rect) => { setLightboxOrigin(rect); setLightboxIndex(index); setLightboxOpen(true); }}
        />
      );
    return (
      <>
        <UnitMobileView
          unit={unit}
          allUnits={allUnits}
          buildingName={buildingName}
          floorNumber={floorNumber}
          basePath={basePath}
          title={title}
          heading={heading}
          typeLabel={typeLabel}
          showStatus={showStatus}
          showPrice={typeConfig.showPrice}
          showLeads={showLeads}
          showCalculator={showCalculator}
          hasFloorStep={hasFloorStep}
          unitIsLand={unitIsLand}
          isDwelling={isDwelling}
          projectSlug={projectSlug}
          mediaTabs={mediaTabs}
          mediaTab={mediaTab}
          onMediaTabChange={mt => { setMobileMedia(mt); setActiveTab(mt); }}
          renderMedia={renderMedia}
          amenities={relevantAmenities}
          hasPointsOfInterest={pointsOfInterest.length > 0}
          scrollToSection={initialTab === 'amenities' || initialTab === 'ubicacion' ? initialTab : undefined}
          shareUrl={shareUrl}
          shareText={shareText}
          onBack={() => router.push(backHref ?? `${basePath}/edificio/${buildingId}`)}
          backLabel={t(backHref ? 'unidad.volverResultados' : 'unidad.volverPlano')}
          onCompare={canCompare ? () => setComparing(true) : undefined}
          onContact={method => contactModal.open(method, { unit })}
        />
        <AnimatePresence>
          {comparing && (
            <CompareView
              unit={unit}
              allUnits={allUnits}
              initialContentType={mediaTab ?? 'planta3d'}
              initialCompareUnitId={initialCompareUnitId}
              onClose={() => setComparing(false)}
              showPrice={typeConfig.showPrice}
              showLeads={showLeads}
              projectSlug={projectSlug}
            />
          )}
        </AnimatePresence>
          {/* Mobile: ficha del ambiente al tocarlo en el plano */}
          <AnimatePresence>
            {planRoomModal && (() => {
              const room = planRoomModal;
              const roomName = room.name || kindLabel(room);
              const canTour = !!room.tourNodeId && tabHasContent.tour360;
              return (
                <motion.div
                  key="plan-room-modal"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 z-[60] flex items-end"
                  onClick={() => setPlanRoomModal(null)}
                >
                  <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
                  <motion.div
                    initial={{ y: '100%' }}
                    animate={{ y: 0 }}
                    exit={{ y: '100%' }}
                    transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                    onClick={e => e.stopPropagation()}
                    className="relative w-full bg-white rounded-t-3xl max-h-[85vh] overflow-y-auto"
                  >
                    <div className="sticky top-0 bg-white flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-gray-900 truncate">{roomName}</h3>
                        <p className="text-xs text-gray-400">
                          {[kindLabel(room), room.area ? `${room.area} m²` : ''].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <button
                        onClick={() => setPlanRoomModal(null)}
                        aria-label={t('unidad.cerrar')}
                        className="w-9 h-9 shrink-0 rounded-full bg-gray-100 flex items-center justify-center"
                      >
                        <svg className="w-5 h-5 text-gray-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>

                    <div className="p-5 space-y-3">
                      {room.imageUrl && (
                        <button
                          type="button"
                          onClick={e => openRoomPhoto(room, e.currentTarget.getBoundingClientRect())}
                          className="relative block w-full aspect-[4/3] rounded-xl overflow-hidden bg-gray-100"
                        >
                          <Image src={room.imageUrl} alt={roomName} fill sizes="100vw" placeholder={BLUR} blurDataURL={shimmerDataUrl(400, 300)} className="object-cover" />
                          {!!room.images?.length && (
                            <span className="absolute bottom-2 right-2 bg-gray-900/80 text-white text-[11px] font-medium rounded-md px-2 py-0.5 backdrop-blur-sm">
                              {t('unidad.masFotos', { count: room.images.length })}
                            </span>
                          )}
                        </button>
                      )}
                      {!!room.features?.length && (
                        <div className="flex flex-wrap gap-1.5">
                          {room.features.map(f => (
                            <span key={f} className="text-xs font-medium text-gray-600 bg-gray-50 border border-gray-200 rounded-full px-2.5 py-1">{etiquetaCatalogo(f, locale)}</span>
                          ))}
                        </div>
                      )}
                      {!!room.notes && <p className="text-sm text-gray-500 whitespace-pre-line">{room.notes}</p>}
                      {canTour && (
                        <button
                          type="button"
                          onClick={() => { setPlanRoomModal(null); handleSelectRoom(room); }}
                          className="w-full mt-1 py-2.5 rounded-xl bg-brand-500 text-white text-sm font-semibold"
                        >
                          {t('unidad.verEn360')}
                        </button>
                      )}
                      {!room.imageUrl && !room.features?.length && !room.notes && !canTour && (
                        <p className="text-sm text-gray-400 py-2">{t('unidad.ambienteSinInfo')}</p>
                      )}
                    </div>
                  </motion.div>
                </motion.div>
              );
            })()}
          </AnimatePresence>
        {overlays}
      </>
    );
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] bg-gray-50 overflow-hidden relative">
      {/* Preload hints for adjacent images to make transitions instant */}
      {nextImgUrl && <link rel="preload" as="image" href={nextImgUrl} />}
      {prevImgUrl && <link rel="preload" as="image" href={prevImgUrl} />}
      {/* ── Left Sidebar ──────────────────────────────────── */}
      <aside
        className={`hidden md:flex fixed inset-y-0 left-0 z-40 md:relative flex-shrink-0 bg-white border-gray-100 flex-col overflow-y-auto transition-all duration-300 shadow-2xl md:shadow-sm ${sidebarCollapsed ? '-translate-x-full md:w-0 md:overflow-hidden md:border-none md:opacity-0' : 'translate-x-0 w-full sm:w-80 md:w-72 border-r md:opacity-100'}`}
      >
        {/* Interior photo */}
        <div className="relative h-44 sm:h-56 md:h-44 bg-gray-100 flex-shrink-0">
          {/* Close button for mobile */}
          <button
            onClick={() => setSidebarCollapsed(true)}
            aria-label={t('unidad.cerrarPanel')}
            className="md:hidden absolute top-4 left-4 w-10 h-10 rounded-full bg-white/80 backdrop-blur flex items-center justify-center shadow z-10"
          >
            <svg className="w-5 h-5 text-gray-800" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
          {unit.interiorImageUrl && (
            <Image 
              src={unit.interiorImageUrl} 
              alt={t('unidad.interior')}
              fill
              sizes="(max-width: 768px) 100vw, 300px"
              priority
              placeholder={BLUR}
              blurDataURL={shimmerDataUrl(300, 176)}
              className="object-cover"
            />
          )}
          <div className="absolute bottom-2 right-2">
            <ShareMenu url={shareUrl} text={shareText} align="right">
              {(trigger) => (
                <button
                  {...trigger}
                  aria-label={t('unidad.compartirUnidad')}
                  className="w-8 h-8 rounded-full bg-white/80 backdrop-blur flex items-center justify-center shadow hover:bg-white transition-colors"
                >
                  <svg className="w-4 h-4 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z" />
                  </svg>
                </button>
              )}
            </ShareMenu>
          </div>
        </div>

        <div className="p-5 flex-1">
          {/* Unit header */}
          <div className="flex items-center justify-between mb-0.5">
            <h2 className="text-lg font-bold text-gray-900">{unit.name}</h2>
            {showStatus && (
              <span className="text-xs font-semibold flex items-center gap-1" style={{ color: statusColor }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: statusColor }} />
                {statusLabel.toUpperCase()}
              </span>
            )}
          </div>
          {!unitIsLand && (
            <p className="text-sm text-gray-400 uppercase tracking-wide mb-4">{isDwelling ? unit.modelName : categoryLabel}</p>
          )}

          {/* Price & Calculator */}
          {(showLeads || showCalculator) && (
            <div className="flex gap-2 mb-4">
              {showLeads && (
                <button
                  onClick={() => contactModal.open(undefined, { unit })}
                  className="flex-1 py-2 rounded-lg border border-gray-200 text-sm text-gray-700 font-medium hover:bg-gray-50 transition-colors"
                >
                  {t('unidad.consultarPrecio')}
                </button>
              )}
              {showCalculator && (
                <button
                  onClick={() => setIsCalculatorOpen(true)}
                  className="px-4 py-2 rounded-lg bg-gray-900 text-white hover:bg-gray-800 transition-colors flex items-center justify-center shadow-sm"
                  title={t('unidad.calculadora')}
                  aria-label={t('unidad.calculadora')}
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 15.75V18m-7.5-6.75h.008v.008H8.25v-.008zm0 2.25h.008v.008H8.25v-.008zm0 2.25h.008v.008H8.25v-.008zm2.25-4.5h.008v.008H10.5v-.008zm0 2.25h.008v.008H10.5v-.008zm0 2.25h.008v.008H10.5v-.008zm2.25-4.5h.008v.008H12.75v-.008zm0 2.25h.008v.008H12.75v-.008zm0 2.25h.008v.008H12.75v-.008zm2.25-4.5h.008v.008H15v-.008zm0 2.25h.008v.008H15v-.008zm0 2.25h.008v.008H15v-.008zm-7.5-7.5h.008v.008H7.5V10.5zm2.25 0h.008v.008H9.75V10.5zm2.25 0h.008v.008H12V10.5zm2.25 0h.008v.008H14.25V10.5z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 7.5h9v3h-9v-3z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </button>
              )}
            </div>
          )}

          <div className="mb-4">
            <DownloadFichaButton projectSlug={projectSlug} unitDbId={unit.dbId} unitName={unit.name} variant="desktop" />
          </div>

          {/* View tabs (Galería / Planta 3D / Planos) */}
          <div className="flex items-center gap-1 overflow-x-auto border border-gray-100 rounded-xl p-1 mb-5 bg-gray-50" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
            {visibleTabs.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-none md:flex-1 w-[72px] md:w-auto flex flex-col items-center gap-1 py-2 rounded-lg text-xs font-medium transition-all duration-150 ${
                  activeTab === tab.id
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-400 hover:text-gray-600'
                }`}
              >
                {tab.icon}
                <span className="truncate w-full text-center px-1">{t(tab.labelKey)}</span>
              </button>
            ))}
          </div>

          {/* Datos | Ambientes — solo si hay ambientes para mostrar; si no,
              los datos van directo como siempre. */}
          {showRoomList && (
            <div role="tablist" aria-label={t('unidad.informacion')} className="flex border-b border-gray-100 mb-4">
              {([
                { id: 'datos', label: t('unidad.datos') },
                { id: 'ambientes', label: t('unidad.ambientesCant', { n: roomFloors.reduce((n, g) => n + g.rooms.length, 0) }) },
              ] as const).map(s => (
                <button
                  key={s.id}
                  role="tab"
                  aria-selected={sidebarSection === s.id}
                  onClick={() => setSidebarSection(s.id)}
                  className={`flex-1 pb-2 -mb-px text-[13px] font-semibold border-b-2 transition-colors ${sidebarSection === s.id ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}

          {showDatos && (
          <>
          {/* Specs */}
          <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3">{t(unitIsLand ? 'unidad.datosLote' : 'unidad.instalaciones')}</h4>
          <motion.div
            initial="hidden"
            animate="visible"
            variants={{
              hidden: { opacity: 0 },
              visible: { opacity: 1, transition: { staggerChildren: 0.1 } }
            }}
            className="space-y-2.5 text-sm text-gray-600"
          >
            <SpecRow label={t(unitIsLand ? 'unidad.spec.superficie' : 'unidad.spec.areaTotal', { n: unit.totalArea })} />
            {!unitIsLand && <SpecRow label={t('unidad.spec.areaInterna', { n: unit.innerArea })} />}
            {!unitIsLand && unit.balconyArea > 0 && <SpecRow label={t('unidad.spec.areaBalcones', { n: unit.balconyArea })} />}
            {!unitIsLand && unit.externalArea > 0 && <SpecRow label={t('unidad.spec.areaExterna', { n: unit.externalArea })} />}
            {!unitIsLand && !!unit.lotSize && <SpecRow label={t('unidad.spec.terreno', { n: unit.lotSize })} />}
            {!unitIsLand && !!unit.ceilingHeight && <SpecRow label={t('unidad.spec.alturaTecho', { n: unit.ceilingHeight })} />}
            {showDwellingData && !showRoomProgram && <SpecRow label={t('unidad.spec.dormitorios', { count: unit.bedrooms })} />}
            {showDwellingData && !showRoomProgram && <SpecRow label={t('unidad.spec.banos', { count: unit.bathrooms })} />}
            {showDwellingData && !showRoomProgram && !hasUnitStep && !!unit.livingRooms && <SpecRow label={t('unidad.spec.livings', { count: unit.livingRooms })} />}
            {showDwellingData && !showRoomProgram && !hasUnitStep && !!unit.kitchens && <SpecRow label={t('unidad.spec.cocinas', { count: unit.kitchens })} />}
            {showDwellingData && !showRoomProgram && !hasUnitStep && !!unit.otherRoomsCount && (
              <SpecRow label={t('unidad.spec.otrosAmbientes', { count: unit.otherRoomsCount, detalle: unit.otherRoomsDescription ? ` (${unit.otherRoomsDescription})` : '' })} />
            )}
            {!unitIsLand && !!unit.floorsCount && unit.floorsCount > 1 && <SpecRow label={t('unidad.spec.plantas', { n: unit.floorsCount })} />}
            {!unitIsLand && !!unit.orientation && <SpecRow label={t('unidad.spec.orientacion', { o: orientacionTexto(unit.orientation, locale) })} />}
            {showDwellingData && unit.hasServiceRoom && <SpecRow label={t('unidad.spec.cuartoServicio')} />}
            {!unitIsLand && !!unit.garageSpaces && (
              <SpecRow label={cocheraLabel(unit, locale)} />
            )}
            {!unitIsLand && !!unit.condition && <SpecRow label={unitConditionLabel(unit.condition, locale)} />}
            {!unitIsLand && !!unit.hoaFee && <SpecRow label={t('unidad.spec.expensas', { precio: formatPrice(unit.hoaFee, unit.currency, locale) })} />}
          </motion.div>

          {/* Comodidades — chips (pileta, quincho, losa radiante, amoblada…). */}
          {!unitIsLand && !!unit.features?.length && (
            <>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400 mt-6 mb-3">{t('unidad.comodidades')}</h4>
              <div className="flex flex-wrap gap-1.5">
                {unit.features.map(f => (
                  <span key={f} className="text-xs font-medium text-gray-600 bg-gray-50 border border-gray-200 rounded-full px-2.5 py-1">{etiquetaCatalogo(f, locale)}</span>
                ))}
              </div>
            </>
          )}
          </>
          )}

          {/* Programa de ambientes — fila expandible: se despliega la foto
              grande, características y (si hay) accesos a 360° y al plano. */}
          {showAmbientes && (
            <>
              <div className="space-y-4">
                {roomFloors.map((group, gi) => (
                  <div key={gi}>
                    {roomFloors.length > 1 && (
                      <p className="text-xs font-semibold text-gray-500 mb-2">{group.label}</p>
                    )}
                    <ul className="space-y-2">
                      {group.rooms.map(room => {
                        const isOpen = expandedRoomId === room.id;
                        const roomName = room.name || kindLabel(room);
                        const canTour = !!room.tourNodeId && tabHasContent.tour360;
                        const canPlan = !!room.polygon && room.polygon.length >= 3 && tabHasContent.plano;
                        const hasDetail = !!room.imageUrl || !!room.features?.length || !!room.notes || canTour || canPlan;
                        return (
                          <li key={room.id} id={`room-row-${room.id}`} className={`rounded-xl border transition-colors ${isOpen ? 'border-gray-200 bg-gray-50/60' : 'border-gray-100 hover:border-gray-200'}`}>
                            <button
                              type="button"
                              onClick={() => hasDetail && setExpandedRoomId(isOpen ? null : room.id)}
                              aria-expanded={hasDetail ? isOpen : undefined}
                              disabled={!hasDetail}
                              className="w-full flex items-center gap-3 p-2.5 text-left disabled:cursor-default"
                            >
                              <div className="relative w-14 h-14 shrink-0 rounded-lg overflow-hidden bg-brand-50 flex items-center justify-center">
                                {room.imageUrl ? (
                                  <Image src={room.imageUrl} alt={roomName} fill sizes="56px" placeholder={BLUR} blurDataURL={shimmerDataUrl(56, 56)} className="object-cover" />
                                ) : (
                                  <PhotoPlaceholderIcon className="w-6 h-6 text-brand-300" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline gap-x-2">
                                  <span className="text-[13.5px] font-semibold text-gray-900">{roomName}</span>
                                  {room.kind && <span className="text-xs text-gray-400">{kindLabel(room)}</span>}
                                  {!!room.area && <span className="text-xs text-gray-400">{room.area} m²</span>}
                                </div>
                                {!isOpen && (room.features?.length || room.notes) && (
                                  <p className="text-xs text-gray-400 mt-0.5 truncate">
                                    {[...(room.features ?? []).map(f => etiquetaCatalogo(f, locale)), room.notes].filter(Boolean).join(' · ')}
                                  </p>
                                )}
                              </div>
                              {hasDetail && (
                                <svg className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                                </svg>
                              )}
                            </button>

                            <AnimatePresence initial={false}>
                              {isOpen && hasDetail && (
                                <motion.div
                                  key="body"
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: 'auto', opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  transition={{ duration: 0.2 }}
                                  className="overflow-hidden"
                                >
                                  <div className="px-2.5 pb-3 space-y-3">
                                    {room.imageUrl ? (
                                      <button
                                        type="button"
                                        onClick={e => openRoomPhoto(room, e.currentTarget.getBoundingClientRect())}
                                        className="relative block w-full aspect-[4/3] rounded-lg overflow-hidden bg-gray-100 group"
                                      >
                                        <Image src={room.imageUrl} alt={roomName} fill sizes="288px" placeholder={BLUR} blurDataURL={shimmerDataUrl(288, 216)} className="object-cover transition-transform group-hover:scale-[1.03]" />
                                        {!!room.images?.length && (
                                          <span className="absolute bottom-2 right-2 bg-gray-900/80 text-white text-[11px] font-medium rounded-md px-2 py-0.5 backdrop-blur-sm">
                                            {t('unidad.masFotos', { count: room.images.length })}
                                          </span>
                                        )}
                                      </button>
                                    ) : (
                                      <div className="w-full aspect-[4/3] rounded-lg bg-gradient-to-br from-brand-50 to-gray-50 flex flex-col items-center justify-center gap-1.5">
                                        <PhotoPlaceholderIcon className="w-8 h-8 text-brand-200" />
                                        <span className="text-[11px] text-gray-400">{t('unidad.sinFotos')}</span>
                                      </div>
                                    )}
                                    {!!room.features?.length && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {room.features.map(f => (
                                          <span key={f} className="text-[11px] font-medium text-gray-600 bg-white border border-gray-200 rounded-full px-2 py-0.5">{etiquetaCatalogo(f, locale)}</span>
                                        ))}
                                      </div>
                                    )}
                                    {!!room.notes && <p className="text-xs text-gray-500 whitespace-pre-line">{room.notes}</p>}
                                    {(canTour || canPlan) && (
                                      <div className="flex gap-2 pt-0.5">
                                        {canTour && (
                                          <button type="button" onClick={() => handleSelectRoom(room)} className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-semibold transition-colors">
                                            <EyeIcon className="w-4 h-4" />
                                            {t('unidad.verEn360')}
                                          </button>
                                        )}
                                        {canPlan && (
                                          <button type="button" onClick={() => showRoomOnPlan(room)} className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-semibold transition-colors">
                                            <MapPinIcon className="w-4 h-4" />
                                            {t('unidad.verEnPlano')}
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Accesos rápidos a tabs de Amenities / Ubicación */}
          {(amenities.length > 0 || pointsOfInterest.length > 0) && (
            <div className="grid grid-cols-2 gap-2 mt-5">
              {amenities.length > 0 && (
                <button
                  onClick={() => setActiveTab('amenities')}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 4.5l7.5 7.5-7.5 7.5m-6-15l7.5 7.5-7.5 7.5" />
                  </svg>
                  {t('nav.amenities')}
                </button>
              )}
              {pointsOfInterest.length > 0 && (
                <button
                  onClick={() => setActiveTab('ubicacion')}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                  </svg>
                  {t('nav.ubicacion')}
                </button>
              )}
            </div>
          )}

          {/* Contact */}
          {showLeads && (
            <div className="mt-5 pt-4 border-t border-gray-100">
              <p className="text-xs text-gray-400 mb-3">{t('unidad.solicitarInfo')}</p>
              <div className="flex items-center gap-3">
                {[
                  { type: 'email' as const, label: t('unidad.solicitarInfo.email'), icon: <svg key="email" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" /></svg> },
                  { type: 'phone' as const, label: t('unidad.solicitarInfo.telefono'), icon: <svg key="phone" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" /></svg> },
                  { type: 'whatsapp' as const, label: t('unidad.solicitarInfo.whatsapp'), icon: <svg key="wa" className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" /></svg> },
                ].filter(item => item.type !== 'whatsapp' || whatsappNumber).map((item, i) => (
                  <button
                    key={i}
                    onClick={() => contactModal.open(item.type, { unit })}
                    aria-label={item.label}
                    className="w-9 h-9 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition-colors"
                  >
                    {item.icon}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* ── Main viewer ───────────────────────────────────── */}
      <div className="flex-1 relative overflow-hidden">

        {/* Top bar — desktop only */}
        <div className="hidden md:flex absolute top-0 left-0 right-0 z-20 flex-wrap items-center justify-between gap-2 px-4 pt-4 pointer-events-none">
          {backHref && (
            <button
              onClick={() => router.push(backHref)}
              className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white shadow text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
              </svg>
              {t('unidad.volverResultados')}
            </button>
          )}
          <div className="flex items-center gap-2 pointer-events-auto min-w-0">
            <Breadcrumbs crumbs={
              hasUnitStep
                ? [
                    { label: projectName, href: basePath || '/' },
                    { label: buildingName, href: `${basePath}/edificio/${buildingId}` },
                    { label: unit.modelName || unit.name },
                  ]
                : // casa: el edificio y la unidad son la misma cosa → un solo crumb
                  [
                    { label: projectName, href: basePath || '/' },
                    { label: buildingName || unit.name },
                  ]
            } />
          </div>

          {/* Floor badge + Cambiar planta */}
          <div className="flex items-center gap-2 pointer-events-auto">
            {canCompare && !isFullscreen && !comparing && (
              <button
                onClick={() => setComparing(true)}
                className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-white shadow text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <rect x="3" y="4" width="7.5" height="16" rx="1" />
                  <rect x="13.5" y="4" width="7.5" height="16" rx="1" />
                </svg>
                {t('unidad.comparador')}
              </button>
            )}
            {hasFloorStep && (
              <>
                <span className="text-sm font-medium text-gray-700 bg-white shadow rounded-lg px-3 py-1.5 whitespace-nowrap">
                  {t('unidad.plantaN', { n: floorNumber })}
                </span>
                <button
                  onClick={() => router.push(`${basePath}/edificio/${buildingId}`)}
                  className="px-4 py-1.5 rounded-lg bg-white shadow text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap"
                >
                  {t('unidad.cambiarPlanta')}
                </button>
              </>
            )}
          </div>
        </div>        {/* Right tab selector (hidden below md — redundant with the sidebar's own
             tab row while the sidebar renders as a full overlay drawer; from md up
             the sidebar sits in-flow and this floating strip has room of its own).
             Solo cubre los tabs de material visual (TABS); en Amenities/Ubicación
             no representa nada seleccionable y flotaba tapando el contenido. */}
        {!tabActive('amenities') && !tabActive('ubicacion') && (
        <div className="hidden md:flex absolute right-4 top-20 z-20 flex-col gap-2">
          {visibleTabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              title={t(tab.labelKey)}
              aria-label={t(tab.labelKey)}
              aria-current={activeTab === tab.id ? 'true' : undefined}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-150 shadow ${
                activeTab === tab.id
                  ? 'bg-gray-900 text-white shadow-lg'
                  : 'bg-white text-gray-400 hover:text-gray-700 hover:bg-gray-50'
              }`}
            >
              {tab.icon}
            </button>
          ))}
        </div>
        )}

        {/* Viewer area — on mobile pad top (top bar) and bottom (bottom nav) */}
        <div className="absolute inset-0 md:top-0 top-[61px] md:bottom-0 bottom-[64px] overflow-hidden">
          <AnimatePresence mode="wait">
            {visibleTabs.length === 0 && (
              <motion.div
                key="no-visual"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 flex items-center justify-center text-gray-400 text-sm px-6 text-center"
              >
                {t('unidad.sinMaterial')}
              </motion.div>
            )}

            {visibleTabs.length > 0 && tabActive('planta3d') && (
              <Planta3DTab unit={unit} bimModel={bimModel} />
            )}

            {tabActive('tour360') && (
              <Tour360Tab
                unit={unit}
                focusNodeId={focusNodeId}
                isFullscreen={isFullscreen}
                onFullscreenChange={setIsFullscreen}
                sunAzimuths={sunAzimuths}
              />
            )}

            {tabActive('plano') && (
              <PlanoTab
                unit={unit}
                hasRooms={hasRooms} hasPlantaPlans={hasPlantaPlans}
                planView={planView}
                onPlanViewChange={setPlanView}
                onSelectRoom={openRoomFichaFromPlan}
                focusRoomId={planFocusRoomId}
              />
            )}

            {tabActive('galeria') && galleryImages.length > 0 && (
              <GaleriaTab
                images={galleryImages}
                activeIndex={galleryIndex}
                onIndexChange={setGalleryIndex}
                onOpenLightbox={(index, rect) => { setLightboxOrigin(rect); setLightboxIndex(index); setLightboxOpen(true); }}
              />
            )}

            {tabActive('vista') && floorView && <VistaTab view={floorView} />}

            {/* ── Amenities tab ── */}
            {tabActive('amenities') && (
              <AmenitiesTab
                amenities={relevantAmenities}
                activeAmenity={activeAmenity}
                onSelectAmenity={(a) => {
                  setActiveAmenity(a);
                  setAmenityImageIndex(0);
                  setAmenityViewMode('fotos');
                  setAmenityLightboxOpen(false);
                }}
                imageIndex={amenityImageIndex}
                onImageIndexChange={setAmenityImageIndex}
                viewMode={amenityViewMode}
                onViewModeChange={setAmenityViewMode}
                listOpen={amenitiesListOpen}
                onListOpenChange={setAmenitiesListOpen}
                onOpenLightbox={(rect) => { setLightboxOrigin(rect); setAmenityLightboxOpen(true); }}
              />
            )}

            {/* ── Ubicación tab ── */}
            {tabActive('ubicacion') && (
              <UbicacionTab
                projectLocation={projectLocation}
                projectLatitude={projectLatitude}
                projectLongitude={projectLongitude}
                pointsOfInterest={pointsOfInterest}
              />
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {comparing && (
            <CompareView
              unit={unit}
              allUnits={allUnits}
              initialContentType={activeTab}
              initialCompareUnitId={initialCompareUnitId}
              onClose={() => setComparing(false)}
              showPrice={typeConfig.showPrice}
              showLeads={showLeads}
              projectSlug={projectSlug}
            />
          )}
        </AnimatePresence>

        {/* Bottom-right: "Ubicación en planta" — el plano real del piso con la
             unidad resaltada. Solo en proyectos con pisos (edificio): en un
             dúplex o loteo repetía la miga de pan, y las plantas internas de
             una casa/dúplex ya se eligen en los tabs Planos / Planta 3D.
             Oculto en galería y en mobile. */}
        {!tabActive('galeria') && !tabActive('vista') && hasFloorStep && floorPlanImage && (
          <button
            onClick={() => router.push(`${basePath}/edificio/${buildingId}?piso=${floorNumber}`)}
            aria-label={t('unidad.verEnPlantaN', { nombre: unit.name, n: floorNumber })}
            className={`hidden md:block absolute right-16 z-20 bg-white rounded-xl shadow-lg overflow-hidden hover:shadow-xl transition-shadow ${
              sidebarCollapsed ? 'bottom-24 md:bottom-5' : 'bottom-5'
            }`}
          >
            {/* El polígono está en % sobre la imagen del plano: el <img> define
                el tamaño (alto fijo, ancho según su proporción) y el SVG lo
                cubre exacto, así la silueta cae donde corresponde. */}
            <div className="relative p-1.5 pb-6">
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={floorPlanImage}
                  alt=""
                  className="block w-auto h-auto max-h-20 max-w-[10rem] select-none"
                  draggable={false}
                />
                {unit.polygon && unit.polygon.length >= 3 && (
                  <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                    <polygon
                      points={unit.polygon.map(p => `${p.x},${p.y}`).join(' ')}
                      vectorEffect="non-scaling-stroke"
                      className="fill-amber-500/50 stroke-amber-600"
                      strokeWidth={1.5}
                    />
                  </svg>
                )}
              </div>
              <span className="absolute inset-x-0 bottom-1 text-center text-gray-700 text-[11px] font-medium leading-tight">{t('unidad.ubicacionEnPlanta')}</span>
            </div>
          </button>
        )}


      </div>

      {overlays}


    </div>
  );
}

// Reemplaza la foto de un ambiente cuando todavía no tiene ninguna cargada
// — antes esa fila del programa de ambientes directamente no mostraba
// nada ahí, lo que la dejaba viendose vacía/rota.
function PhotoPlaceholderIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909M18 20.25H6a2.25 2.25 0 0 1-2.25-2.25V6A2.25 2.25 0 0 1 6 3.75h12A2.25 2.25 0 0 1 20.25 6v12A2.25 2.25 0 0 1 18 20.25Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 8.25h.008v.008H15V8.25Z" />
    </svg>
  );
}

function MapPinIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z" />
    </svg>
  );
}

function SpecRow({ label }: { label: string }) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, x: -10 },
        visible: { opacity: 1, x: 0, transition: { duration: 0.3 } }
      }}
      className="flex items-center gap-2 text-gray-600"
    >
      <span className="w-1 h-1 rounded-full bg-gray-300 flex-shrink-0" />
      {label}
    </motion.div>
  );
}

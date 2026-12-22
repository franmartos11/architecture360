import type { Locale } from '@/lib/i18n/locales';
import type { ProjectContacto } from '@/lib/contacto';
// ─── Unit availability status ──────────────────────────────────────
export type UnitStatus = 'available' | 'reserved' | 'sold';

// ─── Tipo de proyecto: forma + propósito ─────────────────────────────
// Dos preguntas independientes, no una — ver comentario largo en
// lib/project-types.ts. ProjectType es la FORMA del desarrollo (define
// la jerarquía y cómo se llama todo); ProjectSaleMode es para QUÉ es
// (define qué secciones de venta se muestran). Cualquier forma puede
// combinarse con cualquier propósito — un loteo puramente ilustrativo
// es tan válido como un edificio en venta.
export type ProjectType = 'edificio' | 'loteo' | 'duplex' | 'casa' | 'unico';
export type ProjectSaleMode = 'venta' | 'showcase';

// ─── View tabs inside unit ─────────────────────────────────────────
export type UnitViewTab = 'planta3d' | 'tour360' | 'plano' | 'galeria' | 'vista' | 'amenities' | 'ubicacion';

// ─── Unit type ─────────────────────────────────────────────────────
// Categorías estándar de aviso — las que ofrece el dropdown para
// departamentos.
export type KnownUnitType = 'monoambiente' | '1 dormitorio' | '2 dormitorios' | '3 dormitorios' | 'penthouse';
// El valor guardado es texto libre: una casa NO elige de una lista, deriva
// su tipología de la cantidad de dormitorios (ver deriveUnitType en
// lib/units.ts) y puede tener 4, 5, 6+. El union laxo mantiene el
// autocompletado de las categorías conocidas sin cerrar la puerta al resto.
export type UnitType = KnownUnitType | (string & {});

// Qué ES la unidad, independiente de la tipología: una vivienda (tiene
// dormitorios, baños, ambientes), un local comercial, o una cochera que se
// vende por separado (la cochera INCLUIDA con un depto sigue siendo un
// parking_spot de ese depto, no una unidad). undefined = vivienda.
export type UnitCategory = 'vivienda' | 'comercial' | 'cochera';

// ─── Tour 360 Types ────────────────────────────────────────────────
export interface TourLinkHotspot {
  yaw: number;
  pitch: number;
  targetNodeId: string;
  targetYaw?: number;
  targetPitch?: number;
  label?: string;
}

export interface TourInfoHotspot {
  yaw: number;
  pitch: number;
  title: string;
  description?: string;
}

// Cámara de una escena 360° (radianes). Es la forma de TourNode.initialView.
export interface TourView {
  yaw: number;
  pitch: number;
  fov: number;
}

export interface TourNode {
  id: string;
  name: string;
  imageUrl: string;
  initialView?: TourView;
  linkHotspots?: TourLinkHotspot[];
  infoHotspots?: TourInfoHotspot[];
  /** Cartel corto opcional que aparece en el visor público al entrar a este ambiente. */
  note?: string;
  /**
   * Ambiente al que pertenece esta vista cuando es una vista EXTRA del
   * ambiente (ej. el living visto desde el sillón). La vista principal se
   * sigue vinculando como siempre, con Room.tourNodeId.
   */
  roomId?: string;
  /** Planta de ese ambiente: 'base' (planta baja/única) o el UnitLevel.id. */
  roomLevel?: string;
  /** Nombre corto de la vista dentro de su ambiente, ej. "Mesa" o "Sillón". */
  viewLabel?: string;
  /**
   * Dónde se sacó la panorámica sobre el plano de ambientes de su planta
   * (% como los polígonos) y hacia dónde apunta yaw = 0 en ese plano
   * (grados en sentido horario desde "arriba" del plano). Lo usa el
   * minimapa del visor para el punto y el cono de dirección.
   */
  planPoint?: TourPlanPoint;
  /** Versión liviana (~1024 px) de la panorámica, generada al subirla. El visor la muestra primero. */
  previewUrl?: string;
}

export interface TourPlanPoint {
  x: number;
  y: number;
  heading?: number;
}

export interface TourData {
  initialNodeId: string;
  nodes: TourNode[];
}

// ─── Hotspot on an aerial image ────────────────────────────────────
export interface AerialHotspot {
  buildingId: string;
  /** Percentage position on the image (0–100) — centro/pin, siempre presente */
  x: number;
  y: number;
  /** Silueta de la torre en la foto (% sobre la imagen) — opcional */
  polygon?: { x: number; y: number }[];
}

// ─── Aerial view slide ─────────────────────────────────────────────
export interface AerialSlide {
  id: string;
  imageUrl: string; // poster/fallback — siempre presente
  videoUrl?: string; // opcional — si está, se reproduce en loop en vez de la foto fija
  label: string; // e.g. "Vista Norte"
  hotspots: AerialHotspot[];
  /**
   * Foto vertical para el celular parado (opcional). Con esta, el celular la
   * muestra en vez de la de siempre (y en vez del video) y usa
   * `mobileHotspots`, marcados aparte sobre ella.
   */
  mobileImageUrl?: string;
  /** Siluetas y pines sobre `mobileImageUrl`. */
  mobileHotspots?: AerialHotspot[];
}

// ─── Unit dot on a floor plan ──────────────────────────────────────
export interface UnitDot {
  unitId: string;
  /** Percentage position on the floor plan image */
  x: number;
  y: number;
  /** Color del marcador — si no está, se usa el color de estado (disponible/reservado/vendido) */
  color?: string;
  /** "pill" (pastilla con el nombre, default) o "dot" (punto simple sin texto) */
  style?: 'pill' | 'dot';
}

// ─── Room/ambiente dentro de una unidad ────────────────────────────
// Un ambiente puede existir SIN polígono: el "programa de ambientes" de una
// casa (nombre + tipo + m² + orientación + características de cada uno) se
// carga en el form de datos, sin plano. El paso de delimitación le agrega
// el polígono después, sobre la misma lista.
export type RoomKind =
  | 'bedroom' | 'bathroom' | 'kitchen' | 'living' | 'dining'
  | 'studio' | 'laundry' | 'storage' | 'other';

export interface Room {
  id: string;
  name: string;
  /** Polígono (% sobre el plano de ambientes de la unidad) — ausente/vacío = ambiente sin delimitar. */
  polygon?: { x: number; y: number }[];
  /** Nodo del tour 360° al que salta al seleccionar este ambiente */
  tourNodeId?: string;
  /** Qué tipo de ambiente es — de acá se derivan los conteos (dormitorios, baños). */
  kind?: RoomKind;
  /** Superficie del ambiente en m². */
  area?: number;
  /** Características, según el tipo de ambiente — ver ROOM_FEATURES_BY_KIND. */
  features?: string[];
  /** Nota libre sobre el ambiente. */
  notes?: string;
  /** Foto principal del ambiente (la que se ve chica en la lista). */
  imageUrl?: string;
  /** Fotos adicionales del ambiente — se ven en el visor al abrir la foto grande. */
  images?: string[];
}

// ─── Nivel adicional de una casa de 2+ plantas ──────────────────────
// La planta baja de una unidad sigue viviendo en roomPlanImage/rooms (igual
// que siempre, para no migrar datos existentes) — "levels" solo guarda las
// plantas de más, una por cada nivel arriba de floorsCount - 1.
export interface UnitLevel {
  id: string;
  label: string;                          // ej. "Piso 1", "Piso 2"
  planImage: string | null;
  /** Render / planta 3D de esta planta. El de la planta baja vive en
   *  unit.floorPlan3dUrl (no se migra el dato existente). */
  plan3dImage?: string | null;
  rooms: Room[];
}

// ─── Cochera marcada en el plano del piso de cocheras ───────────────
// La cochera de un depto está dibujada sobre el plano de OTRO piso (el
// subsuelo), no sobre el del piso de la unidad — por eso guarda a qué piso
// pertenece, además de su forma. Es la forma tal cual se guarda en
// units.parking_spots.
export interface ParkingSpot {
  /** floors.id del piso de cocheras sobre cuyo plan_image está dibujada. */
  floorId: string;
  /** Etiqueta opcional del espacio, ej. "C-12". */
  label?: string;
  /** Polígono en % sobre el plan_image de ese piso. */
  polygon: { x: number; y: number }[];
}

// La misma cochera ya resuelta para el sitio público: el plano del piso
// referenciado se completa en mapProject() (data/project-repository.ts),
// porque la unidad vive en un piso y su cochera en otro.
export interface UnitParkingSpot extends ParkingSpot {
  /** plan_image del piso de cocheras — vacío si ese piso todavía no tiene plano. */
  planImage?: string;
  /** Etiqueta del piso de cocheras, ej. "Subsuelo 1". */
  floorLabel?: string;
}

// ─── Floor ─────────────────────────────────────────────────────────
export type FloorKind = 'units' | 'amenity' | 'offices' | 'technical' | 'parking' | 'other';

export interface Floor {
  id: string;
  number: number;
  label: string;        // e.g. "Planta 1", "L" for lobby
  planImage: string;    // floor plan image URL
  unitDots: UnitDot[];
  /** Vocación del piso — ausente o 'units' es un piso residencial normal. */
  floorKind?: FloorKind;
  /** Texto libre para floorKind !== 'units', ej. "Pileta y solárium". */
  floorKindDescription?: string;
  /** Fotos de la vista desde este piso, una por orientación — ver lib/floor-views.ts. */
  viewPhotos?: FloorViewPhoto[];
  /** Panorámica 360° (equirectangular) de la vista desde este piso. */
  viewPanorama?: string;
}

export type ViewDirection = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SO' | 'O' | 'NO';
export interface FloorViewPhoto {
  direction: ViewDirection;
  url: string;
}

// ─── Real estate unit ──────────────────────────────────────────────
export interface Unit {
  id: string;
  /** uuid real de la fila (units.id). `id` es el código legible y es lo que usan URLs y front. */
  dbId: string;
  name: string;         // e.g. "N01-07"
  modelName: string;    // e.g. "DUET 106 JARDIN"
  buildingId: string;
  floorId: string;
  floor: number;
  type: UnitType;
  category?: UnitCategory;
  totalArea: number;    // m²
  innerArea: number;    // m²
  balconyArea: number;  // m²
  externalArea: number; // m²
  bedrooms: number;
  bathrooms: number;
  hasServiceRoom: boolean;
  lotSize?: number;      // superficie de terreno (m²) — solo aplica a casa
  ceilingHeight?: number;      // altura de techo (m) — solo aplica a casa
  garageSpaces?: number;       // total de cocheras (= cubiertas + descubiertas) — undefined/0 = sin cochera
  garageType?: 'cubierta' | 'descubierta';
  garageCovered?: number;      // cocheras cubiertas — solo casa
  garageUncovered?: number;    // cocheras descubiertas — solo casa
  condition?: 'a_estrenar' | 'en_construccion' | 'en_pozo' | 'usada';  // estado/antigüedad — solo casa
  features?: string[];         // comodidades (pileta, quincho, losa radiante, amoblada, apto crédito…) — solo casa
  livingRooms?: number;        // cantidad de livings — solo aplica a casa
  kitchens?: number;           // cantidad de cocinas — solo aplica a casa
  otherRoomsCount?: number;    // otros ambientes (lavadero, depósito, etc.) — solo casa
  otherRoomsDescription?: string;
  hoaFee?: number;       // expensas mensuales — solo aplica a casa en barrio privado
  floorsCount?: number;  // cantidad de plantas de la casa — undefined se trata como 1
  price?: number;        // undefined means "consultar precio"
  currency?: string;     // ISO 4217, ej. "USD" — undefined se trata como "USD"
  status: UnitStatus;
  /** Cardinal hacia donde mira la unidad (derivado de orientationDegrees), ej. "NE". */
  orientation?: string;
  /** Grados (0-359) hacia donde mira la unidad — se carga con la brújula del paso Datos. */
  orientationDegrees?: number;
  tourImageUrl?: string;       // 360 equirectangular (legacy, single node)
  tourData?: TourData;         // Multi-node 360 tour data
  floorPlan3dUrl?: string;     // render 3D del edificio/planta
  plan3dUrl?: string;          // esquema 3D técnico de la planta
  technicalPlanUrl?: string;   // plano arquitectónico 2D con rótulos
  interiorImageUrl?: string;   // thumbnail interior photo
  galleryImages?: string[];    // array of interior/exterior image URLs
  polygon?: { x: number; y: number }[]; // optional polygon for masterplan
  roomPlanImage?: string;      // plano de ambientes de la planta baja/única
  rooms?: Room[];              // ambientes delimitados de la planta baja/única
  levels?: UnitLevel[];        // plantas adicionales (casa de 2+ niveles) — ver floorsCount
  /** Cocheras de la unidad marcadas sobre el plano del piso de cocheras — ver UnitParkingSpot. */
  parkingSpots?: UnitParkingSpot[];
}

// ─── Building (tower) ──────────────────────────────────────────────
export interface Building {
  id: string;
  name: string;         // e.g. "Torre A", "TREVO"
  floors: Floor[];
  totalFloors: number;
  /** Recorrido 360° exclusivo de esta torre (además del commonAreasTour general) */
  amenitiesTour?: TourData;
  coverImage?: string;
  /** Grados (0-359, horario) desde el norte real hacia donde apunta yaw=0 de amenitiesTour — undefined = sin calibrar */
  tourOrientationDegrees?: number;
}

// ─── Amenity (pileta, gym, SUM, etc.) ───────────────────────────────
export interface Amenity {
  id: string;
  name: string;
  description?: string;
  /** Galería de renders — la primera es la foto de la fila en la landing */
  images: string[];
  /** Categoría libre para agrupar/filtrar (ej. "Aire libre", "Bienestar") — ver lib/amenities.ts. */
  category?: string;
  /** Datos libres clave/valor (ej. SUPERFICIE → "240 m²") — cada amenity muestra los que cargó el admin. */
  specs?: { key: string; value: string }[];
  /** Ubicación en texto libre, ej. "Piso 9 · rooftop" o "Subsuelo 1". */
  location?: string;
  /** Floor.id del piso en cuyo plano está ubicada — puede ser de cualquier torre. */
  floorId?: string;
  /** Pin en % sobre el plano de ese piso — sin pin explícito, el centro del polígono. */
  pin?: { x: number; y: number };
  /** Silueta en % sobre el plano de ese piso. */
  polygon?: { x: number; y: number }[];
  /** undefined = amenity de todo el complejo; con valor, exclusiva de esa torre (Building.id) */
  buildingId?: string;
  /**
   * Nodo dentro del tour correspondiente para el botón "Recorrer en 360°":
   * si buildingId está definido, es un nodo de Building.amenitiesTour;
   * si no, es un nodo de Project.commonAreasTour.
   */
  tourNodeId?: string;
  /** Link a un recorrido 3D externo (ej. Matterport) para el botón "Ver recorrido 3D". */
  tour3dUrl?: string;
}

// ─── Point of interest (colegio, salud, comercio, etc.) ─────────────
export type PoiCategory = 'colegio' | 'salud' | 'comercio' | 'transporte' | 'entretenimiento' | 'otro';

export interface PointOfInterest {
  id: string;
  name: string;
  category: PoiCategory;
  description?: string;
  distanceLabel?: string; // ej. "5 min caminando"
  image?: string;
  latitude?: number;
  longitude?: number;
  /** Tiempos de viaje calculados via Distance Matrix API (en minutos) */
  walkMinutes?: number;
  driveMinutes?: number;
  bikeMinutes?: number;
}

// ─── Antes / Después (reciclaje, rehabilitación) ─────────────────────
// ─── Avance de obra ─────────────────────────────────────────────────
// Igual para cualquier tipo de proyecto: las etapas las define cada uno
// (nombre, orden y cantidad) — la lista por tipo de lib/construction-progress
// es solo una sugerencia para arrancar. Todo es opcional salvo que haya
// algo para mostrar (ver hasConstructionProgress).
export interface ConstructionStage {
  id: string;
  label: string;
  /** yyyy-mm-dd — cuándo empezó / terminó (o se espera que termine). Opcionales: sin fechas la etapa se ubica solo por orden. */
  from?: string;
  to?: string;
}

export interface ConstructionUpdate {
  id: string;
  /** yyyy-mm-dd. */
  date: string;
  /** id de una de las etapas — opcional. */
  stageId?: string;
  title: string;
  body?: string;
  /** La primera es la portada; todas entran al time-lapse. */
  images: string[];
  /** Clip corto (mp4/webm, URL http(s)) — opcional. Va en lugar de la portada en la historia y como cuadro del time-lapse. */
  video?: string;
  /** Desde dónde se sacó ("Frente", "Dron") — texto libre, opcional. */
  view?: string;
  /** true = borrador: la ve solo el admin. Ausente = publicada (lo ya guardado antes de este campo sigue visible). */
  draft?: boolean;
  /** Timestamp ISO de cuándo se mandó esta entrada por correo a los interesados — lo pone el servidor, para no mandarla dos veces. */
  notifiedAt?: string;
}

export interface ConstructionProgress {
  stages: ConstructionStage[];
  /** id de la etapa en curso — sin esto se toma la de la última actualización. */
  currentStageId?: string;
  /** 0-100 — sin esto no se muestra el número. */
  percent?: number;
  /** Texto libre ("Diciembre 2027", "Posesión desde junio") — las entregas casi nunca se anuncian con día exacto. */
  deliveryEstimate?: string;
  /** yyyy-mm-dd — inicio de obra, para contar "mes N de obra". Opcional. */
  startedAt?: string;
  updates: ConstructionUpdate[];
  /**
   * Timestamp ISO del último guardado — lo pone el servidor (PATCH
   * /api/admin/project), nunca el panel. El panel lo reenvía como
   * `constructionProgressBase` para que el servidor rechace con 409 un
   * guardado que pisaría lo que otra persona guardó en el medio.
   */
  updatedAt?: string;
}

export interface BeforeAfterPair {
  label: string;
  beforeImage: string;
  afterImage: string;
}

// Overrides de color puntuales sobre los tokens del preset elegido — ver
// ThemePreset['tokens'] en lib/theme-presets.ts (mismas keys, todas
// opcionales acá: lo que no se pisa sigue viniendo del preset).
export interface ThemeColorOverrides {
  bg?: string;
  bgAlt?: string;
  bgAccent?: string;
  surface?: string;
  text?: string;
  textOnDark?: string;
  accent?: string;
}

// Tema visual de la landing — ver lib/theme-presets.ts. Vacío/sin
// presetKey = preset "natural" (el look de siempre). headingFont/bodyFont
// son una key de lib/fonts.ts (curada) o "custom:<fontId>" (ver tabla
// `fonts`, cuenta-scoped — reusable entre proyectos del mismo dueño).
// customColors pisa colores puntuales del preset; backgroundImageUrl es
// el fondo de pantalla general del sitio (no confundir con la foto de
// fondo del hero, que es aparte — ver PortadaEditor).
export type WebTemplateKey = 'inmersiva' | 'comercial' | 'editorial';

export interface FaqItem {
  question: string;
  answer: string;
}

export interface QualityItem {
  category: string;
  detail: string;
}

export interface VideoBlock {
  title?: string;
  url: string;
  caption?: string;
}

export interface PaymentPlanStep {
  label: string;
  value: string;
  note?: string;
}

export interface HighlightItem {
  kicker: string;
  title: string;
  detail?: string;
}

export interface ThemeConfig {
  presetKey?: string;
  headingFont?: string;
  bodyFont?: string;
  customColors?: ThemeColorOverrides;
  backgroundImageUrl?: string;
  /** Pisa el radio de esquinas del preset — mismo formato que ThemePreset.tokens.radius (valor CSS, ej. '0px'). */
  radius?: string;
  /** Variante predefinida de portada + disposición de componentes en la landing pública. */
  webTemplate?: WebTemplateKey;
  /** Bloques configurables desde /admin/sitio. */
  faqItems?: FaqItem[];
  qualitiesItems?: QualityItem[];
  videoBlock?: VideoBlock;
  paymentPlanItems?: PaymentPlanStep[];
  paymentPlanNote?: string;
  highlightsItems?: HighlightItem[];
  /**
   * Foto de portada para el celular (vertical). La portada de siempre
   * (masterplan_image) es horizontal y, a pantalla completa en un celular
   * parado, se recorta y se estira ~3 veces. Opcional: sin esta, se usa la
   * de siempre. Solo la usa el hero Inmersivo (los otros la muestran en una
   * caja horizontal).
   */
  heroMobileImage?: string;
}

export interface CustomFont {
  id: string;
  name: string;
  fileUrl: string;
  format: string;
}

export interface SavedTheme {
  id: string;
  name: string;
  config: ThemeConfig;
}

// ─── Colaborador acreditado en un proyecto (crédito confirmado) ──────
export interface ProjectCollaborator {
  handle: string;
  displayName: string;
  avatarImage?: string;
  contribution: string;
}

// ─── Post del feed ────────────────────────────────────────────────────
// Publicar requiere tener perfil — por eso el autor siempre tiene
// handle/displayName, a diferencia de un comentario de proyecto.
export interface Post {
  id: string;
  body: string;
  imageUrl?: string;
  createdAt: string;
  author: {
    handle: string;
    displayName: string;
    avatarImage?: string;
  };
}

export type ProfileAccountType = 'person' | 'company';

// ─── Secciones de perfil profesional ─────────────────────────────────
export interface ProfileExperience {
  company: string;
  role: string;
  startYear: string;
  /** Vacío o undefined = "Presente" */
  endYear?: string;
  description?: string;
}

export interface ProfileEducation {
  institution: string;
  career: string;
  startYear: string;
  endYear?: string;
}

export interface ProfileCertification {
  name: string;
  issuer: string;
  year: string;
  url?: string;
  imageUrl?: string;
}

export interface ProfileAward {
  name: string;
  issuer?: string;
  year?: string;
  url?: string;
}

/** Aptitud con nivel 1 (básico) a 3 (avanzado) — ver migración de `skills` en schema.sql. */
export interface ProfileSkill {
  label: string;
  level: 1 | 2 | 3;
}

export type ProfileAvailability = 'open' | 'hiring' | 'busy';

// ─── Perfil público (portfolio con varios proyectos agrupados) ───────
// Opt-in — no toda cuenta tiene uno. Se crea recién cuando el usuario
// define su handle en /admin/portfolio.
export interface Profile {
  id: string;
  handle: string;
  displayName: string;
  accountType: 'person' | 'company';
  /** Titular profesional — se lee debajo del nombre en el feed y las búsquedas. */
  headline?: string | null;
  /** Matrícula profesional (ej. "CAC 12.345"). */
  license?: string | null;
  availability?: ProfileAvailability;
  bio: string | null;
  avatarImage: string | null;
  bannerImage: string | null;
  location: string | null;
  contactEmail?: string;
  whatsapp?: string;
  linkedinUrl?: string;
  instagramUrl?: string;
  websiteUrl?: string;
  /** Especialidades de la práctica (Vivienda unifamiliar, Comercial, etc.) */
  specialties?: string[];
  languages?: string[];
  /** Aptitudes / habilidades, cada una con su nivel — badges en el perfil público */
  skills?: ProfileSkill[];
  /** Solo para account_type='person' */
  experiences?: ProfileExperience[];
  /** Solo para account_type='person' */
  education?: ProfileEducation[];
  /** Solo para account_type='person' */
  certifications?: ProfileCertification[];
  /** Solo para account_type='person' */
  awards?: ProfileAward[];
  /** Portfolio visible para cualquiera con el link. Default true. */
  isPublic?: boolean;
  /** Mostrar los chips de contacto (WhatsApp/email/redes) en el perfil público. Default true. */
  showContact?: boolean;
  /** Permitir que buscadores indexen el perfil. Default true. */
  isIndexed?: boolean;
  /** Proyecto propio elegido como destacado del portfolio — reemplaza el heurístico anterior. */
  featuredProjectId?: string | null;
}

// Fila liviana para /directorio — no la ficha completa de Profile,
// solo lo que hace falta para una tarjeta de búsqueda.
export interface DirectoryProfile {
  id: string;
  handle: string;
  displayName: string;
  accountType: ProfileAccountType;
  avatarImage?: string;
  bio?: string;
  location?: string;
  projectCount: number;
  /** Para que sitemap.ts pueda excluir perfiles con "Aparecer en buscadores" apagado. */
  isIndexed?: boolean;
}

// Proyecto tal como aparece listado dentro de un portfolio — un
// subconjunto liviano de Project, no la ficha completa (no hace falta
// nada de edificios/unidades/tours para una tarjeta en una grilla).
export interface PortfolioProjectSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  masterplanImage: string;
  projectType: ProjectType;
  academicYear?: string;
}

// ─── Project ───────────────────────────────────────────────────────
// ─── Traducción guardada de un campo (multi-idioma, etapa 2) ─────────
// Ver lib/i18n/contenido/localizar.ts.
export interface TraduccionGuardada {
  locale: Locale;
  clave: string;
  /** Huella del castellano del que salió (lib/i18n/contenido/campos.ts huella()). */
  fuente_hash: string;
  texto: string;
}

export interface Project {
  id: string;
  /** Número (solo dígitos) del bot de WhatsApp conectado; ausente si no hay bot conectado. */
  whatsappNumber?: string;
  /** El proyecto es de una empresa en prueba: el pie del sitio público lleva "Hecho con Atrium". */
  isTrial?: boolean;
  /** Botón de consulta: modo y número efectivo (bot o manual). Ver lib/contacto. */
  contacto?: ProjectContacto;
  /** Chat del sitio (asistente del bot) encendido; ausente si no hay. */
  chat?: { nombreBot: string | null };
  /** Idiomas activos del sitio público: castellano siempre, primero. */
  locales: Locale[];
  /**
   * Traducciones del contenido (content_translations). Solo servidor: viaja
   * con el proyecto cacheado y getSiteProject la saca al localizar.
   */
  traducciones?: TraduccionGuardada[];
  slug: string;
  name: string;
  description: string;
  /** Bajada corta del hero — distinta de `description` (el texto largo de "Sobre el proyecto"). */
  tagline?: string;
  /** Orden/habilitación de las secciones de la landing — ver lib/project-sections.ts. Vacío = orden por defecto. */
  sectionConfig?: { key: string; enabled: boolean }[];
  /** Paleta/tipografía de la landing — ver lib/theme-presets.ts. Vacío = preset "natural". */
  themeConfig?: ThemeConfig;
  location: string;
  /** Coordenadas para centrar el mapa de la sección Ubicación */
  latitude?: number;
  longitude?: number;
  masterplanImage: string;
  /** PDF "brief" del proyecto para el cliente; ausente si no se cargó. */
  briefPdfUrl?: string;
  projectType: ProjectType;
  saleMode: ProjectSaleMode;
  /** Ficha académica — solo tiene sentido (y solo se completa) en proyectos showcase. */
  academicInstitution?: string;
  academicCareer?: string;
  academicTutor?: string;
  academicYear?: string;
  academicTeam?: string;
  /** Bocetos, maquetas, diagramas — aparte de las fotos finales. */
  processGallery: string[];
  /** Pares antes/después — para reciclaje o rehabilitación. */
  beforeAfter: BeforeAfterPair[];
  /** Avance de obra — etapas, porcentaje y actualizaciones con fotos. undefined = sin cargar. */
  constructionProgress?: ConstructionProgress;
  /** Créditos confirmados — quién trabajó en el proyecto, más allá del dueño. */
  collaborators: ProjectCollaborator[];
  aerialSlides: AerialSlide[];
  buildings: Building[];
  units: Unit[];
  amenities: Amenity[];
  pointsOfInterest: PointOfInterest[];
  /** Recorrido 360° de espacios comunes: pasillos, pileta, parrilla, etc. */
  commonAreasTour?: TourData;
  /** Grados (0-359, horario) desde el norte real hacia donde apunta yaw=0 de commonAreasTour — undefined = sin calibrar */
  tourOrientationDegrees?: number;
  /** Ajustes del recorrido completo del proyecto (capítulos ocultos, unidad que se muestra por tipología). null = todo automático. */
  projectTourSettings?: ProjectTourSettings | null;
  /** Qué muestra el sitio público. null = valores por defecto (ver lib/site-display.ts). */
  siteDisplay?: SiteDisplay | null;
  bimModels: BimModel[];
}

/** Unidad ubicada en el plano conjunto. */
export interface CombinedPlanUnit { polygon?: { x: number; y: number }[]; x: number; y: number }

/** units: clave = Unit.dbId. x/y y polígono en % sobre imageUrl. */
export interface CombinedPlan { imageUrl: string; units: Record<string, CombinedPlanUnit> }

/** project.site_display — los tres interruptores del sitio público. */
export interface SiteDisplay {
  projectTour?: boolean;
  unitsPlan?: 'per-building' | 'combined';
  unitsList?: boolean;
  combinedPlan?: CombinedPlan | null;
  /** Transiciones animadas entre vistas del 360 (vuelo a la vecina). Sin guardar = prendidas. */
  tourTransitions?: boolean;
  /** Botones del Asistente IA en el celular. Sin guardar = apagados. */
  chatMobile?: boolean;
}

/** project.project_tour_settings */
export interface ProjectTourSettings {
  /** Ids de capítulo ocultos en el recorrido completo. */
  hidden?: string[];
  /** Clave de tipología (`<buildingId>:<modelName normalizado>`) → Unit.dbId de la unidad que se muestra. */
  representatives?: Record<string, string>;
  /** Estilo de las piezas del visor: 'glass' (vidrio, el normal) o 'theme' (los colores del tema del sitio). */
  look?: TourLook;
}

export type TourLook = 'glass' | 'theme';

// ─── Filter state ──────────────────────────────────────────────────
export interface FloorFilterState {
  status: UnitStatus | 'all';
  type: UnitType | 'all';
}

// ─── Lead (contacto capturado desde el sitio público) ───────────────
// Fila cruda de la tabla `leads` de Supabase (snake_case), tal como la
// devuelven /api/admin/leads y /api/admin/leads/[id].
export interface Lead {
  id: string;
  project_id: string | null;
  unit_id: string | null;
  unit_name: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  method: string | null;
  message: string | null;
  source: string | null;
  /** Canal atribuido (?ref= / utm_source) — se cruza por texto con project_channels.slug. */
  ref?: string | null;
  /** Idioma del comprador que dejó el contacto; filas viejas no lo traen. */
  locale?: Locale;
  /** Visitante del sitio (analítica) que dejó el contacto. */
  visitor_id?: string | null;
  status: string;
  wa_conversacion_id: string | null;
  /** Lo completa el bot de WhatsApp al avisar (ver lib/whatsapp-bot/calificacion.ts). */
  calificacion?: CalificacionLead | null;
  /** Descartada desde el panel (sale de la bandeja y de los conteos); null si está activa. */
  discarded_at?: string | null;
  created_at: string;
}

export type TemperaturaLead = 'frio' | 'tibio' | 'caliente';

/** Calificación del lead que arma la IA del bot con lo que dijo el cliente. */
export interface CalificacionLead {
  temperatura: TemperaturaLead;
  presupuesto: string | null;
  ambientes: number | null;
  plazo: string | null;
  proposito: 'vivir' | 'invertir' | 'ambos' | null;
  financiacion: boolean | null;
  actualizada_at: string;
}

// ─── Modelos BIM ────────────────────────────────────────────────────
export type BimModelStatus = 'processing' | 'ready' | 'failed';
export type BimSourceFormat = 'ifc' | 'glb';

/** Resumen del modelo convertido — lo llena la Fase 2 (ingesta). */
export interface BimModelStats {
  elements: number;
  storeys: number;
  triangles: number;
  bytes: number;
}

export interface BimModel {
  id: string;
  /** Proyecto dueño de la pieza — nunca null: BIM es contenido de un proyecto. */
  projectId: string;
  /** Opcional: Plantas a las que pertenece esta pieza. */
  floorIds: string[];
  /** Opcional: Unidades a las que pertenece esta pieza. */
  unitIds: string[];
  title: string;
  description: string;
  sourceFormat: BimSourceFormat | null;
  /** IFC/GLB original, para descarga o reproceso. Null en piezas solo-imágenes. */
  sourceUrl: string | null;
  /** Lo único que baja el visitante. Null hasta que se sube un modelo (Fase 2). */
  geometryUrl: string | null;
  /** Árbol de elementos + propiedades — solo cuando el origen fue IFC. */
  propertiesUrl: string | null;
  galleryImages: string[];
  coverImage: string | null;
  stats: BimModelStats | null;
  status: BimModelStatus;
  /** Solo se muestra al autor, nunca en la vista pública. */
  errorMessage: string | null;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

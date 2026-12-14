import { cache } from 'react';
import { parseStoredViewPhotos } from '@/lib/floor-views';
import { unstable_cache } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getRequestUser } from '@/lib/supabase/auth';
import { createPublicClient } from '@/lib/supabase/public';
import { demoProject } from './mockData';
import { getPublicBimModelsByProject } from './bim-repository';
import { flattenBuildingTree, type NestedBuildingRow } from './building-tree';
import type { AerialSlide, Amenity, Building, Floor, PointOfInterest, Project, ProjectCollaborator, Unit, BimModel } from '@/types';
import { hasRoomProgram, roomCounts, allProgramRooms, parseOrientation } from '@/lib/units';
import { getProjectTypeConfig } from '@/lib/project-types';
import { polygonCenter } from '@/lib/amenities';
import { parseConstructionProgress } from '@/lib/construction-progress-sanitize';
import { hasRole, rankToRole } from '@/lib/project-roles';
import { withoutDraftUpdates } from '@/lib/construction-progress-public';
import { leerChatPublico } from '@/lib/chat/public-chat';
import { resolverContacto } from '@/lib/contacto';
import { parseLocales } from '@/lib/i18n/project-locales';
import { after } from 'next/server';
import { getLocale } from '@/lib/i18n/server';
import type { Locale } from '@/lib/i18n/locales';
import { localizarProyecto } from '@/lib/i18n/contenido/localizar';
import type { TraduccionGuardada } from '@/types';
import type {
  ProjectRow, BuildingRow, FloorRow, UnitRow, AerialSlideRow, AerialHotspotRow, HotspotVariant, AmenityRow, PointOfInterestRow,
} from '@/types/database';

interface CollaboratorJoinRow {
  contribution: string;
  profile: { handle: string; display_name: string; avatar_image: string | null } | null;
}

const SUPABASE_CONFIGURED =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// ─── Mapea las filas de Supabase a los tipos que ya consume el sitio ─
function mapProject(
  project: ProjectRow,
  buildingRows: BuildingRow[],
  floorRows: FloorRow[],
  unitRows: UnitRow[],
  slideRows: AerialSlideRow[],
  hotspotRows: AerialHotspotRow[],
  amenityRows: AmenityRow[],
  poiRows: PointOfInterestRow[],
  collaboratorRows: CollaboratorJoinRow[],
  bimModels: BimModel[]
): Project {
  const buildingSlugById = new Map(buildingRows.map(b => [b.id, b.slug]));

  // Tipo "casa": el edificio y la unidad SON el proyecto — su nombre real
  // de cara al público es el del proyecto, sin importar con qué nombre se
  // hayan creado en la base (evita "Casa CASA" en migas, títulos, etc.).
  const isSingleUnit = !getProjectTypeConfig(project.project_type, project.sale_mode).hasUnitStep;

  // La cochera de un depto está dibujada sobre el plano de OTRO piso (el
  // subsuelo de cocheras), así que la fila de la unidad sola no alcanza para
  // pintarla: guarda el floorId, no la imagen. Acá — que es el único lugar
  // donde ya están a mano TODOS los pisos del proyecto — se le adosa el
  // plan_image (y la etiqueta) de ese piso, y el visor público no necesita
  // ninguna consulta extra.
  const floorById = new Map(floorRows.map(f => [f.id, f]));

  const units: Unit[] = unitRows.map(u => {
    const floor = floorRows.find(f => f.id === u.floor_id)!;
    const building = buildingRows.find(b => b.id === floor.building_id)!;
    // Cuando la unidad tiene un programa de ambientes cargado (rooms con
    // `kind`), esa lista es la fuente de verdad de los conteos — los
    // contadores planos de la fila quedan como dato viejo/de respaldo.
    // Suma todas las plantas (planta baja + levels) para casas de 2+ pisos.
    const allRooms = allProgramRooms(u.rooms, u.levels);
    const program = hasRoomProgram(allRooms);
    const counts = roomCounts(allRooms);
    return {
      id: u.code,
      dbId: u.id,
      name: isSingleUnit ? project.name : u.code,
      modelName: u.model_name ?? '',
      buildingId: building.slug,
      floorId: u.floor_id,
      floor: floor.number,
      type: u.type,
      category: u.category ?? 'vivienda',
      totalArea: Number(u.total_area ?? 0),
      innerArea: Number(u.inner_area ?? 0),
      balconyArea: Number(u.balcony_area ?? 0),
      externalArea: Number(u.external_area ?? 0),
      bedrooms: program ? counts.bedrooms : u.bedrooms,
      bathrooms: program ? counts.bathrooms : Number(u.bathrooms),
      hasServiceRoom: u.has_service_room,
      lotSize: u.lot_size != null ? Number(u.lot_size) : undefined,
      ceilingHeight: u.ceiling_height != null ? Number(u.ceiling_height) : undefined,
      garageSpaces: u.garage_spaces,
      garageType: u.garage_type ?? undefined,
      garageCovered: u.garage_covered ?? undefined,
      garageUncovered: u.garage_uncovered ?? undefined,
      condition: u.condition ?? undefined,
      features: u.features?.length ? u.features : undefined,
      livingRooms: program ? counts.living : u.living_rooms,
      kitchens: program ? counts.kitchen : u.kitchens,
      otherRoomsCount: program ? counts.other : u.other_rooms_count,
      otherRoomsDescription: u.other_rooms_description ?? undefined,
      hoaFee: u.hoa_fee != null ? Number(u.hoa_fee) : undefined,
      floorsCount: u.floors_count ?? 1,
      price: u.price != null ? Number(u.price) : undefined,
      currency: u.currency ?? undefined,
      status: u.status,
      orientation: parseOrientation(u.orientation).cardinal,
      orientationDegrees: parseOrientation(u.orientation).degrees,
      tourImageUrl: u.tour_image_url ?? undefined,
      tourData: u.tour_data ?? undefined,
      floorPlan3dUrl: u.floor_plan_3d_url ?? undefined,
      plan3dUrl: u.plan_3d_url ?? undefined,
      technicalPlanUrl: u.technical_plan_url ?? undefined,
      interiorImageUrl: u.interior_image_url ?? undefined,
      galleryImages: u.gallery_images ?? undefined,
      polygon: u.polygon ?? undefined,
      roomPlanImage: u.room_plan_image ?? undefined,
      rooms: u.rooms ?? undefined,
      levels: u.levels ?? undefined,
      parkingSpots: u.parking_spots?.length
        ? u.parking_spots.map(spot => ({
            ...spot,
            planImage: floorById.get(spot.floorId)?.plan_image ?? undefined,
            floorLabel: floorById.get(spot.floorId)?.label,
          }))
        : undefined,
    };
  });

  const buildings: Building[] = buildingRows.map(b => ({
    id: b.slug,
    name: isSingleUnit ? project.name : b.name,
    totalFloors: b.total_floors,
    amenitiesTour: b.amenities_tour ?? undefined,
    coverImage: b.cover_image ?? undefined,
    tourOrientationDegrees: b.tour_orientation_degrees ?? undefined,
    floors: floorRows
      .filter(f => f.building_id === b.id)
      .sort((a, c) => a.number - c.number)
      .map((f): Floor => ({
        id: f.id,
        number: f.number,
        label: f.label,
        planImage: f.plan_image ?? '',
        unitDots: f.unit_dots ?? [],
        floorKind: f.floor_kind ?? 'units',
        floorKindDescription: f.floor_kind_description ?? undefined,
        viewPhotos: parseStoredViewPhotos(f.view_photos),
        viewPanorama: f.view_panorama || undefined,
      })),
  }));

  const amenities: Amenity[] = amenityRows
    .filter(a => a.visible)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(a => ({
      id: a.id,
      name: a.name,
      description: a.description ?? undefined,
      images: a.images ?? [],
      category: a.category ?? undefined,
      specs: a.specs ?? [],
      location: a.location ?? undefined,
      floorId: a.floor_id ?? undefined,
      pin: a.pin ?? (a.polygon?.length ? polygonCenter(a.polygon) : undefined),
      polygon: a.polygon?.length ? a.polygon : undefined,
      buildingId: a.building_id ? buildingSlugById.get(a.building_id) : undefined,
      tourNodeId: a.tour_node_id ?? undefined,
      tour3dUrl: a.tour_3d_url ?? undefined,
    }));

  // Cada foto con sus marcas: las de la de siempre y, aparte, las de la
  // foto del celular. Sin la columna variant (base sin actualizar) todo es
  // de la de siempre.
  const slideHotspots = (slideId: string, variant: HotspotVariant) => hotspotRows
    .filter(h => h.slide_id === slideId && (h.variant ?? 'desktop') === variant)
    .map(h => ({
      buildingId: buildingSlugById.get(h.building_id) ?? '',
      x: Number(h.x),
      y: Number(h.y),
      polygon: h.polygon ?? undefined,
    }));

  const aerialSlides: AerialSlide[] = slideRows
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(s => ({
      id: s.id,
      imageUrl: s.image_url,
      videoUrl: s.video_url ?? undefined,
      label: s.label,
      hotspots: slideHotspots(s.id, 'desktop'),
      ...(s.mobile_image_url ? { mobileImageUrl: s.mobile_image_url, mobileHotspots: slideHotspots(s.id, 'mobile') } : {}),
    }));

  const pointsOfInterest: PointOfInterest[] = poiRows
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(p => ({
      id: p.id,
      name: p.name,
      category: p.category,
      description: p.description ?? undefined,
      distanceLabel: p.distance_label ?? undefined,
      image: p.image ?? undefined,
      latitude: p.latitude != null ? Number(p.latitude) : undefined,
      longitude: p.longitude != null ? Number(p.longitude) : undefined,
      walkMinutes: p.walk_minutes != null ? Number(p.walk_minutes) : undefined,
      driveMinutes: p.drive_minutes != null ? Number(p.drive_minutes) : undefined,
      bikeMinutes: p.bike_minutes != null ? Number(p.bike_minutes) : undefined,
    }));

  const collaborators: ProjectCollaborator[] = collaboratorRows
    .filter(c => c.profile)
    .map(c => ({
      handle: c.profile!.handle,
      displayName: c.profile!.display_name,
      avatarImage: c.profile!.avatar_image ?? undefined,
      contribution: c.contribution,
    }));

  return {
    id: project.id,
    slug: project.slug,
    name: project.name,
    description: project.description ?? '',
    tagline: project.tagline ?? undefined,
    sectionConfig: project.section_config ?? undefined,
    themeConfig: project.theme_config ?? undefined,
    location: project.location ?? '',
    latitude: project.latitude != null ? Number(project.latitude) : undefined,
    longitude: project.longitude != null ? Number(project.longitude) : undefined,
    masterplanImage: project.masterplan_image ?? '',
    briefPdfUrl: project.brief_pdf_url || undefined,
    projectType: project.project_type,
    saleMode: project.sale_mode,
    academicInstitution: project.academic_institution ?? undefined,
    academicCareer: project.academic_career ?? undefined,
    academicTutor: project.academic_tutor ?? undefined,
    academicYear: project.academic_year ?? undefined,
    academicTeam: project.academic_team ?? undefined,
    processGallery: project.process_gallery ?? [],
    beforeAfter: project.before_after ?? [],
    constructionProgress: parseConstructionProgress(project.construction_progress) ?? undefined,
    collaborators,
    aerialSlides,
    buildings,
    units,
    amenities,
    pointsOfInterest,
    bimModels,
    commonAreasTour: project.common_areas_tour ?? undefined,
    tourOrientationDegrees: project.tour_orientation_degrees ?? undefined,
    projectTourSettings: project.project_tour_settings ?? null,
    siteDisplay: project.site_display ?? null,
    locales: parseLocales(project.locales),
  };
}

/** Tag de caché de un proyecto. El admin lo invalida al guardar (ver lib/revalidate-project.ts). */
export const projectCacheTag = (slug: string) => `project:${slug}`;

/**
 * Para las páginas públicas (y el sitemap).
 *
 * Dos diferencias con getProjectBySlug, que es la que usa /admin/sitio para
 * su preview en vivo:
 *
 * - Filtra por published. El preview del admin no puede, porque el modo
 *   borrador existe justamente para ver el proyecto antes de publicarlo.
 * - Lee con el cliente público (sin cookies) y el resultado queda cacheado
 *   bajo el tag del proyecto. Un microsite es el mismo para todos los
 *   visitantes anónimos, y antes se rearmaba entero en cada visita: cuatro
 *   consultas encadenadas a Supabase, ~800ms, multiplicado por cada persona
 *   que entra. Ahora se arma una vez y se rehace cuando el admin guarda algo
 *   de ese proyecto (o cuando pasa el revalidate, como red de seguridad por
 *   si un cambio entra por fuera de la app).
 */
export const getPublicProjectBySlug = cache(async (slug: string): Promise<Project | undefined> => {
  if (!SUPABASE_CONFIGURED) {
    return slug === demoProject.slug ? demoProject : undefined;
  }
  try {
    return await readPublicProject(slug)(slug);
  } catch (err) {
    if (err instanceof PublicProjectNotFound) return undefined;
    throw err;
  }
});

/**
 * "No existe / no está publicado" viaja como excepción y no como undefined
 * a propósito: unstable_cache guarda cualquier valor que devuelva, undefined
 * incluido. Así estaba antes, y alcanzaba con que el dueño abriera el link
 * con el proyecto en borrador para que el 404 quedara cacheado hasta una
 * hora — y como la invalidación de Next sirve la entrada vieja una vez más
 * mientras revalida, publicar no lo arreglaba en la primera visita. Una
 * excepción no se cachea, así que el negativo se vuelve a preguntar siempre.
 */
class PublicProjectNotFound extends Error {}

/**
 * Falló una consulta al armar el proyecto. Se tira en vez de seguir con la
 * lista vacía: adentro de unstable_cache, un error no se guarda, pero un
 * proyecto "sin unidades" por un timeout pasajero quedaba cacheado una hora
 * para todos los visitantes.
 */
export class ProjectLoadError extends Error {
  constructor(tabla: string, cause: { message?: string; code?: string }) {
    super(`No se pudo leer ${tabla}: ${cause.message ?? 'error desconocido'}`);
    this.name = 'ProjectLoadError';
  }
}

export interface SiteProjectView {
  project: Project;
  /** true cuando es un borrador que ve su dueño o un miembro: el sitio NO es público. */
  isDraftPreview: boolean;
  /** Solo en la vista previa: si quien mira puede publicar (administrador o
   *  más). Con el sitio publicado es siempre false — no hay nada que publicar. */
  canPublish: boolean;
  /**
   * Traducciones vigentes o no de los planes de pago (`plan:*`) en el idioma
   * de la vista; vacío en castellano. Los planes viven en calculator_settings,
   * fuera del Project: quien los lee los traduce con localizarPlanes (la ficha
   * PDF). Salen de la misma lectura del proyecto, sin otra consulta.
   */
  traduccionesPlanes?: TraduccionGuardada[];
}

/**
 * Lo que leen las páginas de /proyecto/[slug]: el proyecto publicado (con
 * caché) y, si no lo hay, el borrador — pero solo para su dueño con sesión
 * iniciada. Sin esto, "Ver sitio" desde el panel daba un 404 mientras el
 * proyecto fuera borrador, sin explicar por qué.
 *
 * El camino del borrador no se cachea (lee con la sesión) y solo se toma
 * cuando el público no encontró nada, así que a un visitante anónimo de un
 * proyecto publicado no le agrega ni una consulta.
 */
export const getSiteProject = cache(async (slug: string, idioma?: Locale): Promise<SiteProjectView | undefined> => {
  const vista = await getSiteProjectSinIdioma(slug);
  if (!vista) return undefined;
  // El contenido de la desarrolladora en el idioma de la página (o en el
  // pedido: la ficha PDF no pasa por el proxy y no tiene el header). Lo que
  // todavía no está traducido (o cambió) se ve en castellano y dispara,
  // después de responder, una traducción del proyecto (con candado: corre
  // una a la vez).
  const locale = idioma ?? await getLocale();
  const { project, pendientes } = localizarProyecto(vista.project, locale);
  if (pendientes > 0 && locale !== 'es' && project.locales.includes(locale)) {
    const projectId = project.id;
    // Import diferido: el trabajo trae el SDK de Claude y el código del bot,
    // que ninguna página necesita para responder (tampoco las en castellano).
    after(async () => {
      const { traducirProyecto } = await import('@/lib/i18n/contenido/ejecutar');
      await traducirProyecto(projectId, { modo: 'auto' });
    });
  }
  const traduccionesPlanes = locale === 'es'
    ? []
    : (vista.project.traducciones ?? []).filter(t => t.locale === locale && t.clave.startsWith('plan:'));
  return { ...vista, project, traduccionesPlanes };
});

const getSiteProjectSinIdioma = cache(async (slug: string): Promise<SiteProjectView | undefined> => {
  const published = await getPublicProjectBySlug(slug);
  if (published) return { project: published, isDraftPreview: false, canPublish: false };
  if (!SUPABASE_CONFIGURED) return undefined;

  const user = await getRequestUser();
  if (!user) return undefined;
  const supabase = await createClient();
  const { data: own } = await supabase
    .from('projects')
    .select('id, owner_id')
    // Sin filtro por dueño: la RLS del cliente de sesión solo devuelve el
    // borrador al dueño o a un miembro aceptado del proyecto.
    .eq('slug', slug)
    .maybeSingle();
  if (!own) return undefined;

  // Publicar pide administrador o más (el mismo corte que la ruta y el
  // trigger). Al dueño no hace falta preguntarle a la RPC; si la RPC falla,
  // el miembro queda sin el botón (la barra se sigue viendo igual).
  let canPublish = own.owner_id === user.id;
  if (!canPublish) {
    const { data: rank, error } = await supabase.rpc('project_role_rank', { p_project_id: own.id });
    if (error) console.error('[getSiteProject] project_role_rank falló:', error);
    canPublish = hasRole(rankToRole(typeof rank === 'number' ? rank : 0), 'administrador');
  }

  const draft = await getProjectBySlug(slug);
  return draft ? { project: draft, isDraftPreview: true, canPublish } : undefined;
});

/** Atajo de getSiteProject para las páginas que solo necesitan el proyecto. */
export const getSiteProjectBySlug = cache(async (slug: string): Promise<Project | undefined> => {
  return (await getSiteProject(slug))?.project;
});

/** Red de seguridad por si un cambio entra por fuera de la app (SQL a mano, otro servicio). */
const PUBLIC_PROJECT_REVALIDATE_SECONDS = 3600;

/**
 * La función cacheada, una por slug y creada una sola vez.
 *
 * unstable_cache tiene que envolver algo estable: si se lo llama adentro del
 * handler se arma una closure nueva en cada request y la caché no se
 * comparte entre ellas (así estaba y por eso no pegaba una).
 */
const publicProjectReaders = new Map<string, (slug: string) => Promise<Project | undefined>>();

function readPublicProject(slug: string) {
  let reader = publicProjectReaders.get(slug);
  if (!reader) {
    reader = unstable_cache(
      async (s: string) => {
        const project = await fetchProjectBySlug(createPublicClient(), s, { onlyPublished: true });
        if (!project) throw new PublicProjectNotFound(s);
        // Los borradores del avance de obra no salen al sitio público (la
        // vista los oculta, pero el blob viaja entero en el HTML). El admin
        // y el preview del dueño leen por getProjectBySlug y los conservan.
        // Las pruebas llevan un "Hecho con Atrium" en el pie. Si no se puede saber, no.
        const isTrial = await Promise.resolve(createPublicClient().rpc('public_project_trial', { p_project_id: project.id }))
          .then(({ data, error }) => !error && data === true)
          .catch(() => false);
        return { ...project, constructionProgress: withoutDraftUpdates(project.constructionProgress), isTrial };
      },
      ['public-project', slug],
      { tags: [projectCacheTag(slug)], revalidate: PUBLIC_PROJECT_REVALIDATE_SECONDS }
    );
    publicProjectReaders.set(slug, reader);
  }
  return reader;
}

export const getProjectBySlug = cache(async (slug: string): Promise<Project | undefined> => {
  if (!SUPABASE_CONFIGURED) {
    return slug === demoProject.slug ? demoProject : undefined;
  }
  // Sin cachear a propósito: es la que alimenta el preview del admin, que
  // tiene que mostrar lo último guardado, borradores incluidos.
  return fetchProjectBySlug(await createClient(), slug);
});

type ProjectQueryClient = Pick<Awaited<ReturnType<typeof createClient>>, 'from' | 'rpc'>;

/**
 * El proyecto tal como lo ve el sitio público (sin novedades borrador de
 * obra), por id, con el cliente que se pase: service-role para el trabajo de
 * traducción, la sesión para la pantalla "Traducciones" del panel. Publicado
 * o no: se puede traducir antes de publicar.
 */
export async function loadProjectForTranslation(supabase: ProjectQueryClient, projectId: string): Promise<Project | undefined> {
  const { data } = await supabase.from('projects').select('slug').eq('id', projectId).maybeSingle();
  const slug = (data as { slug?: string } | null)?.slug;
  if (!slug) return undefined;
  const project = await fetchProjectBySlug(supabase, slug);
  return project && { ...project, constructionProgress: withoutDraftUpdates(project.constructionProgress) };
}

/** Las consultas en sí, sin decidir con qué cliente ni si se cachean. */
async function fetchProjectBySlug(
  supabase: ProjectQueryClient,
  slug: string,
  { onlyPublished = false }: { onlyPublished?: boolean } = {}
): Promise<Project | undefined> {
  // El filtro de publicado va acá y no en una consulta aparte: antes el
  // camino público preguntaba primero "¿está publicado?" y recién después
  // traía el proyecto, pagando una ida y vuelta de más.
  const projectQuery = supabase.from('projects').select('*').eq('slug', slug);
  const { data: project, error: projectError } = await (onlyPublished ? projectQuery.eq('published', true) : projectQuery).maybeSingle();
  // Un error de la base no es "no existe": se tira (500) en vez de devolver
  // undefined, que el sitio mostraba como 404 a visitantes y a Google.
  if (projectError) throw new ProjectLoadError('projects', projectError);
  if (!project) return undefined;

  // Todo lo que solo depende de project.id se pide en paralelo. buildings,
  // floors y units vienen embebidos en una sola consulta: antes eran tres
  // idas y vueltas encadenadas (cada una necesitaba los ids de la anterior),
  // ~570ms contra los ~196ms que cuesta pedirlos juntos. Como es latencia y
  // no volumen, el ahorro es el mismo para un proyecto chico que para uno
  // grande. slides→hotspots sigue siendo la única cadena real acá adentro.
  const conIngles = parseLocales(project.locales).includes('en');
  const [buildingsResult, { slides, hotspots }, amenities, pointsOfInterest, collaborators, bimModels, whatsappDigits, publicChat, traducciones] = await Promise.all([
    supabase.from('buildings').select('*, floors(*, units(*))').eq('project_id', project.id),
    (async () => {
      const { data: slideRows, error: slidesError } = await supabase
        .from('aerial_slides')
        .select('*')
        .eq('project_id', project.id)
        .order('sort_order');
      if (slidesError) throw new ProjectLoadError('aerial_slides', slidesError);
      const slides = (slideRows ?? []) as AerialSlideRow[];

      const { data: hotspotRows, error: hotspotsError } = slides.length
        ? await supabase.from('aerial_hotspots').select('*').in('slide_id', slides.map(s => s.id))
        : { data: [], error: null };
      if (hotspotsError) throw new ProjectLoadError('aerial_hotspots', hotspotsError);
      return { slides, hotspots: (hotspotRows ?? []) as AerialHotspotRow[] };
    })(),
    supabase
      .from('amenities')
      .select('*')
      .eq('project_id', project.id)
      .order('sort_order')
      .then(({ data, error }) => { if (error) throw new ProjectLoadError('amenities', error); return (data ?? []) as AmenityRow[]; }),
    supabase
      .from('points_of_interest')
      .select('*')
      .eq('project_id', project.id)
      .order('sort_order')
      .then(({ data, error }) => { if (error) throw new ProjectLoadError('points_of_interest', error); return (data ?? []) as PointOfInterestRow[]; }),
    supabase
      .from('project_collaborators')
      .select('contribution, profile:profiles(handle, display_name, avatar_image)')
      .eq('project_id', project.id)
      .eq('status', 'accepted')
      .then(({ data, error }) => { if (error) throw new ProjectLoadError('project_collaborators', error); return (data ?? []) as unknown as CollaboratorJoinRow[]; }),
    getPublicBimModelsByProject(project.id, supabase),
    onlyPublished
      ? Promise.resolve(supabase.rpc('public_project_whatsapp', { p_project_id: project.id }))
          .then(({ data }) => (typeof data === 'string' ? data.replace(/\D/g, '') : ''))
          .catch(() => '')
      : Promise.resolve(''),
    onlyPublished
      ? leerChatPublico((fn, args) => supabase.rpc(fn, args), project.id)
      : Promise.resolve(null),
    // Traducciones del contenido: solo si el sitio tiene otro idioma (el
    // castellano no paga la consulta). Ver lib/i18n/contenido/localizar.ts.
    conIngles ? readContentTranslations(supabase, project.id) : Promise.resolve(undefined),
  ]);
  // Nota: PostgREST corta a 1000 filas por defecto. El límite pega sobre los
  // buildings (el nivel de arriba), no sobre lo embebido — al revés de las
  // consultas sueltas que esto reemplazó, donde el tope caía justo sobre
  // `units`, que es la tabla que más crece.
  if (buildingsResult.error) throw new ProjectLoadError('buildings', buildingsResult.error);
  const { buildings, floors, units } = flattenBuildingTree(
    (buildingsResult.data ?? []) as NestedBuildingRow[]
  );

  const mapped = mapProject(project as ProjectRow, buildings, floors, units, slides, hotspots, amenities, pointsOfInterest, collaborators, bimModels);
  if (whatsappDigits) mapped.whatsappNumber = whatsappDigits;
  mapped.contacto = resolverContacto(project as ProjectRow, whatsappDigits);
  if (publicChat) mapped.chat = publicChat;
  if (traducciones) mapped.traducciones = traducciones;
  return mapped;
}

/** content_translations del proyecto, paginado (PostgREST corta a 1000 filas). Un error deja el sitio en castellano. */
async function readContentTranslations(supabase: ProjectQueryClient, projectId: string): Promise<TraduccionGuardada[]> {
  const PAGINA = 1000;
  const filas: TraduccionGuardada[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await supabase
      .from('content_translations')
      .select('locale, clave, fuente_hash, texto')
      .eq('project_id', projectId)
      .order('clave')
      .range(desde, desde + PAGINA - 1);
    if (error) {
      console.error('[project] no se pudieron leer las traducciones:', error.message);
      return filas;
    }
    filas.push(...((data ?? []) as TraduccionGuardada[]));
    if ((data ?? []).length < PAGINA) return filas;
  }
}

import { revalidateProjectBySlug } from '@/lib/revalidate-project';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { hasRole } from '@/lib/project-roles';
import { parseJsonBody } from '@/lib/api-validate';
import { sanitizeText, sanitizeMultiline } from '@/lib/sanitize';
import { PROJECT_SALE_MODES, isValidTypeCombo, getProjectTypeConfig } from '@/lib/project-types';
import { getPublishReadiness, describeMissing } from '@/lib/publish-readiness';
import { getProjectBySlug } from '@/data/project-repository';
import { parseConstructionProgress, stampConstructionProgress } from '@/lib/construction-progress-sanitize';
import { slugify } from '@/lib/slug';
import { safeUrl } from '@/lib/schema-parts';
import { themeConfigSchema, sectionConfigSchema, processGallerySchema, beforeAfterSchema, commonAreasTourSchema, constructionProgressSchema } from '@/lib/project-schemas';
import { serverError } from '@/lib/api-errors';
import { removeOrphanedMedia } from '@/lib/storage-cleanup';
import type { ConstructionProgress } from '@/types';
import { normalizarEmailAvisos, normalizarWhatsapp } from '@/lib/contacto';

const TRIAL_PUBLISH_ERROR = 'Tu prueba venció: no se puede publicar. Escribinos para seguir.';

const SALE_MODE_KEYS = Object.keys(PROJECT_SALE_MODES) as [string, ...string[]];

// sectionConfig/themeConfig/commonAreasTour/processGallery/beforeAfter son
// blobs JSON con forma propia (config del sitio, tema, tour 360°, galería de
// proceso): su forma y sus topes viven en lib/project-schemas.ts. Antes eran
// z.unknown() y entraba cualquier cosa de cualquier tamaño, que después se
// servía (con caché) a cada visitante — en el tema, además, los valores
// terminan como variables CSS del sitio público.
const planPoint = z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) });

const projectPatchSchema = z.object({
  name: z.string().max(200).optional(),
  // Link público (/proyecto/[slug]) — editable desde Configuración. Se
  // normaliza con slugify y tiene que ser único entre TODOS los proyectos.
  slug: z.string().min(1).max(120).optional(),
  // Propósito del desarrollo (para vender / solo mostrar) — editable desde
  // Configuración. La FORMA (project_type: edificio/casa/loteo…) NO se
  // toca acá: se fija al crear el proyecto y define toda la jerarquía.
  // Sin CHECK en la base (ver supabase/schema.sql), la validación vive acá.
  saleMode: z.enum(SALE_MODE_KEYS).optional(),
  // Columnas de texto opcionales: la fila las trae como null en un
  // proyecto recién creado, y el form las reenvía tal cual al guardar
  // cualquier otro campo (ej. la foto del masterplan). `.nullable()` para
  // no rechazar ese null — el handler lo sanea a '' igual.
  description: z.string().max(5000).nullable().optional(),
  tagline: z.string().max(300).nullable().optional(),
  sectionConfig: sectionConfigSchema.optional(),
  themeConfig: themeConfigSchema.optional(),
  location: z.string().max(300).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  masterplanImage: safeUrl.nullable().optional(),
  // Portada para el celular: vive dentro de theme_config, pero se manda
  // aparte y se mezcla acá con lo guardado para no pisar colores, FAQ, etc.
  // (las pantallas que la cargan no tienen el theme_config a mano).
  // '' o null = sacarla.
  heroMobileImage: z.union([safeUrl, z.literal('')]).nullable().optional(),
  briefPdfUrl: safeUrl.nullable().optional(),
  // Botón de consulta del sitio (Configuración): formulario o WhatsApp
  // directo, al número del bot o a uno manual. Administrador o más.
  contactoModo: z.enum(['formulario', 'whatsapp']).optional(),
  contactoWhatsappOrigen: z.enum(['bot', 'manual']).optional(),
  contactoWhatsappManual: z.string().max(40).nullable().optional(),
  consultasEmail: z.string().max(254).nullable().optional(),
  consultasEmailActivo: z.boolean().optional(),
  commonAreasTour: commonAreasTourSchema.optional(),
  tourOrientationDegrees: z.number().min(0).max(360).nullable().optional(),
  // Recorrido completo del proyecto (Inmersivo → Recorrido): capítulos
  // ocultos, la unidad que se muestra por tipología y el estilo del visor.
  // null = todo automático.
  projectTourSettings: z.object({
    hidden: z.array(z.string().max(200)).max(200).optional(),
    representatives: z.record(z.string().max(300), z.string().max(100)).optional(),
    look: z.enum(['glass', 'theme']).optional(),
  }).nullable().optional(),
  // Qué muestra el sitio público. Parcial: lo que llega reemplaza a lo
  // guardado y lo que no, se conserva (ver el merge más abajo).
  // combinedPlan: null borra el plano conjunto.
  siteDisplay: z.object({
    projectTour: z.boolean().optional(),
    unitsPlan: z.enum(['per-building', 'combined']).optional(),
    unitsList: z.boolean().optional(),
    tourTransitions: z.boolean().optional(),
    chatMobile: z.boolean().optional(),
    combinedPlan: z.object({
      imageUrl: safeUrl,
      units: z.record(z.string().max(100), z.object({
        polygon: z.array(planPoint).max(200).optional(),
        x: z.number().min(0).max(100),
        y: z.number().min(0).max(100),
      })).refine(r => Object.keys(r).length <= 500),
    }).nullable().optional(),
  }).optional(),
  academicInstitution: z.string().max(200).nullable().optional(),
  academicCareer: z.string().max(200).nullable().optional(),
  academicTutor: z.string().max(200).nullable().optional(),
  academicYear: z.string().max(20).nullable().optional(),
  academicTeam: z.string().max(500).nullable().optional(),
  processGallery: processGallerySchema.optional(),
  beforeAfter: beforeAfterSchema.optional(),
  // Avance de obra: el schema corta la forma y el tamaño; el contenido lo
  // sanea entero parseConstructionProgress (null = sin avance cargado).
  constructionProgress: constructionProgressSchema.optional(),
  // updatedAt del avance tal como lo cargó el panel. Si viene y no coincide
  // con lo guardado, otra persona guardó en el medio: 409, no se pisa.
  // Sin este campo el guardado es incondicional (panel viejo, scripts).
  constructionProgressBase: z.string().max(40).nullable().optional(),
  showInPortfolio: z.boolean().optional(),
  published: z.boolean().optional(),
});

/** Todas las fotos y clips de un avance (con repetidos: una URL puede estar en dos entradas). */
function progressMediaUrls(progress: ConstructionProgress): string[] {
  return progress.updates.flatMap(u => [...u.images, ...(u.video ? [u.video] : [])]);
}

export async function GET(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  const access = await requireProjectAccess(projectId);
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const { supabase } = access;

  const { data: project, error } = await supabase.from('projects').select('*').eq('id', projectId).maybeSingle();
  if (error) return serverError(error);
  if (!project) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  const [{ data: buildings }, { slides, hotspots }, { data: amenities }, { data: pointsOfInterest }, { data: collaborators }, comments, unitsTotal, unitsPriced] = await Promise.all([
    supabase.from('buildings').select('*').eq('project_id', project.id).order('slug'),
    (async () => {
      const { data: slides } = await supabase
        .from('aerial_slides')
        .select('*')
        .eq('project_id', project.id)
        .order('sort_order');
      const slideIds = (slides ?? []).map(s => s.id);
      const { data: hotspots } = slideIds.length
        ? await supabase.from('aerial_hotspots').select('*').in('slide_id', slideIds)
        : { data: [] };
      return { slides: slides ?? [], hotspots: hotspots ?? [] };
    })(),
    supabase.from('amenities').select('*').eq('project_id', project.id).order('sort_order'),
    supabase.from('points_of_interest').select('*').eq('project_id', project.id).order('sort_order'),
    supabase
      .from('project_collaborators')
      .select('*, profile:profiles(handle, display_name, avatar_image)')
      .eq('project_id', project.id)
      .order('created_at'),
    (async () => {
      const { data: commentRows } = await supabase
        .from('project_comments')
        .select('*')
        .eq('project_id', project.id)
        .order('created_at', { ascending: false });
      const rows = commentRows ?? [];
      // Sin FK real entre project_comments.author_id y profiles (profiles
      // es opt-in) — join manual, igual que en /api/comments.
      const authorIds = [...new Set(rows.map(c => c.author_id))];
      const { data: profiles } = authorIds.length
        ? await supabase.from('profiles').select('id, handle, display_name, avatar_image').in('id', authorIds)
        : { data: [] };
      const profileById = new Map((profiles ?? []).map(p => [p.id, p]));
      return rows.map(c => ({ ...c, author: profileById.get(c.author_id) ?? null }));
    })(),
    // Conteos (head, sin traer filas) para la checklist de publicación: un
    // select de filas toparía con el límite de 1000 de PostgREST y daría
    // totales parciales en proyectos grandes.
    supabase
      .from('units')
      .select('id, floors!inner(buildings!inner(project_id))', { count: 'exact', head: true })
      .eq('floors.buildings.project_id', project.id),
    supabase
      .from('units')
      .select('id, floors!inner(buildings!inner(project_id))', { count: 'exact', head: true })
      .eq('floors.buildings.project_id', project.id)
      .not('price', 'is', null),
  ]);

  // Si falla algún conteo no tiramos el GET entero: la checklist degrada a
  // "sin precios cargados" y queda el error en el log.
  let unitPrices = { total: unitsTotal.count ?? 0, priced: unitsPriced.count ?? 0 };
  if (unitsTotal.error || unitsPriced.error) {
    console.error('[project GET] no se pudieron contar los precios de las unidades', unitsTotal.error ?? unitsPriced.error);
    unitPrices = { total: 0, priced: 0 };
  }

  return NextResponse.json({
    project,
    buildings: buildings ?? [],
    slides: slides ?? [],
    hotspots: hotspots ?? [],
    amenities: amenities ?? [],
    pointsOfInterest: pointsOfInterest ?? [],
    collaborators: collaborators ?? [],
    comments,
    unitPrices,
  });
}

export async function PATCH(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  const access = await requireProjectAccess(projectId, { revalidate: true });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const { supabase, role } = access;

  const parsed = await parseJsonBody(request, projectPatchSchema);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;

  // Permisos por campo, antes de cualquier consulta: el editor y el gestor
  // editan contenido, pero la visibilidad y la dirección del sitio son del
  // administrador (o más) y el portfolio es solo del dueño.
  if (body.showInPortfolio !== undefined && role !== 'dueño') {
    return NextResponse.json({ error: 'Solo el dueño puede cambiar la visibilidad en el portfolio' }, { status: 403 });
  }
  if ((body.published !== undefined || body.slug !== undefined) && !hasRole(role, 'administrador')) {
    return NextResponse.json({ error: 'Solo un administrador o el dueño puede publicar o cambiar la dirección del sitio' }, { status: 403 });
  }
  const tocaContacto = body.contactoModo !== undefined || body.contactoWhatsappOrigen !== undefined || body.contactoWhatsappManual !== undefined
    || body.consultasEmail !== undefined || body.consultasEmailActivo !== undefined;
  if (tocaContacto && !hasRole(role, 'administrador')) {
    return NextResponse.json({ error: 'Solo un administrador o el dueño puede cambiar el botón de consulta' }, { status: 403 });
  }
  // Número manual: vacío/null lo borra; si vino algo, tiene que ser válido.
  let contactoManual: string | null | undefined;
  if (body.contactoWhatsappManual !== undefined) {
    contactoManual = normalizarWhatsapp(body.contactoWhatsappManual);
    if (body.contactoWhatsappManual?.trim() && !contactoManual) {
      return NextResponse.json({ error: 'El número de WhatsApp tiene que tener entre 8 y 15 dígitos, con código de país.' }, { status: 400 });
    }
  }
  // Correo de avisos de consultas: vacío/null lo borra; si vino algo, tiene que ser un correo.
  let consultasEmail: string | null | undefined;
  if (body.consultasEmail !== undefined) {
    consultasEmail = normalizarEmailAvisos(body.consultasEmail);
    if (body.consultasEmail?.trim() && !consultasEmail) {
      return NextResponse.json({ error: 'El correo para avisos de consultas no es válido.' }, { status: 400 });
    }
  }

  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) updates.name = sanitizeText(body.name, 200);

  // El propósito nuevo tiene que ser compatible con la forma ya guardada
  // (ej. un "Proyecto único" no puede pasar a "venta") — ver isValidTypeCombo.
  if (body.saleMode !== undefined) {
    const { data: current } = await supabase
      .from('projects').select('project_type').eq('id', projectId).maybeSingle();
    if (!isValidTypeCombo(current?.project_type ?? '', body.saleMode)) {
      return NextResponse.json({ error: `La forma de este proyecto no admite el propósito "${body.saleMode}".` }, { status: 400 });
    }
    updates.sale_mode = body.saleMode;
  }
  // Slug anterior, para invalidar también su caché si cambia (la
  // revalidación automática de requireProjectAccess lee el slug DESPUÉS del
  // update, así que solo limpiaría el nuevo).
  let previousSlug: string | null = null;
  if (body.slug !== undefined) {
    // 63 = máximo de una etiqueta DNS: el slug también es subdominio
    // cuando NEXT_PUBLIC_ROOT_DOMAIN está configurado. Sin guiones colgando
    // después de cortar.
    const slug = slugify(body.slug).slice(0, 63).replace(/-+$/, '');
    if (!slug) return NextResponse.json({ error: 'El link tiene que tener al menos una letra o un número.' }, { status: 400 });
    const { data: taken } = await supabase.from('projects').select('id').eq('slug', slug).neq('id', projectId).maybeSingle();
    if (taken) return NextResponse.json({ error: 'Ese link ya lo usa otro proyecto. Probá con otro.' }, { status: 409 });
    const { data: current } = await supabase.from('projects').select('slug').eq('id', projectId).maybeSingle();
    previousSlug = current?.slug && current.slug !== slug ? current.slug : null;
    updates.slug = slug;
  }
  if (body.description !== undefined) updates.description = sanitizeMultiline(body.description, 5000);
  if (body.tagline !== undefined) updates.tagline = sanitizeText(body.tagline, 300);
  if (body.sectionConfig !== undefined) updates.section_config = body.sectionConfig;
  if (body.themeConfig !== undefined) updates.theme_config = body.themeConfig;
  if (body.heroMobileImage !== undefined) {
    let base = body.themeConfig;
    if (base === undefined) {
      const { data: row } = await supabase.from('projects').select('theme_config').eq('id', projectId).maybeSingle();
      base = (row?.theme_config ?? {}) as typeof base;
    }
    const resto: Record<string, unknown> = { ...(base ?? {}) };
    delete resto.heroMobileImage;
    updates.theme_config = body.heroMobileImage ? { ...resto, heroMobileImage: body.heroMobileImage } : resto;
  }
  if (body.location !== undefined) updates.location = sanitizeText(body.location, 300);
  // Pin del proyecto: los tiempos de viaje de los puntos de interés se
  // miden desde acá, así que si se mueve hay que recalcularlos (ver abajo).
  let previousCoords: { latitude: number | null; longitude: number | null } | null = null;
  if (body.latitude !== undefined || body.longitude !== undefined) {
    const { data: row } = await supabase.from('projects').select('latitude, longitude').eq('id', projectId).maybeSingle();
    previousCoords = row ?? { latitude: null, longitude: null };
  }
  if (body.latitude !== undefined) updates.latitude = body.latitude;
  if (body.longitude !== undefined) updates.longitude = body.longitude;
  if (body.masterplanImage !== undefined) updates.masterplan_image = body.masterplanImage;
  if (body.briefPdfUrl !== undefined) updates.brief_pdf_url = body.briefPdfUrl || null;
  if (body.contactoModo !== undefined) updates.contacto_modo = body.contactoModo;
  if (body.contactoWhatsappOrigen !== undefined) updates.contacto_whatsapp_origen = body.contactoWhatsappOrigen;
  if (contactoManual !== undefined) updates.contacto_whatsapp_manual = contactoManual;
  if (consultasEmail !== undefined) updates.consultas_email = consultasEmail;
  if (body.consultasEmailActivo !== undefined) updates.consultas_email_activo = body.consultasEmailActivo;
  if (body.commonAreasTour !== undefined) updates.common_areas_tour = body.commonAreasTour;
  if (body.tourOrientationDegrees !== undefined) updates.tour_orientation_degrees = body.tourOrientationDegrees;
  if (body.projectTourSettings !== undefined) updates.project_tour_settings = body.projectTourSettings;
  if (body.siteDisplay !== undefined) {
    // Mezcla con lo guardado: la tarjeta de Configuración y el editor del
    // plano conjunto guardan claves distintas y no tienen que pisarse.
    const { data: row, error: readError } = await supabase.from('projects').select('site_display').eq('id', projectId).maybeSingle();
    // Sin lo guardado no se puede mezclar: guardar igual pisaría el plano conjunto y los demás interruptores.
    if (readError) return serverError(readError);
    updates.site_display = { ...((row?.site_display as object | null) ?? {}), ...body.siteDisplay };
  }
  if (body.academicInstitution !== undefined) updates.academic_institution = sanitizeText(body.academicInstitution, 200);
  if (body.academicCareer !== undefined) updates.academic_career = sanitizeText(body.academicCareer, 200);
  if (body.academicTutor !== undefined) updates.academic_tutor = sanitizeText(body.academicTutor, 200);
  if (body.academicYear !== undefined) updates.academic_year = sanitizeText(body.academicYear, 20);
  if (body.academicTeam !== undefined) updates.academic_team = sanitizeText(body.academicTeam, 500);
  if (body.processGallery !== undefined) updates.process_gallery = body.processGallery;
  if (body.beforeAfter !== undefined) updates.before_after = body.beforeAfter;
  // Avance guardado antes de este PATCH: sirve para el chequeo de conflicto y
  // para saber qué fotos dejaron de usarse (se borran después del update).
  let previousProgress: ConstructionProgress | null = null;
  let nextProgress: ConstructionProgress | null = null;
  if (body.constructionProgress !== undefined) {
    const { data: row } = await supabase.from('projects').select('construction_progress').eq('id', projectId).maybeSingle();
    previousProgress = parseConstructionProgress(row?.construction_progress);
    if (body.constructionProgressBase !== undefined && (previousProgress?.updatedAt ?? null) !== body.constructionProgressBase) {
      return NextResponse.json(
        { error: 'Alguien más guardó el avance de obra mientras lo editabas. Recargá para ver lo nuevo antes de volver a guardar.', code: 'construction_progress_conflict' },
        { status: 409 }
      );
    }
    const parsed = parseConstructionProgress(body.constructionProgress);
    nextProgress = parsed ? stampConstructionProgress(parsed) : null;
    updates.construction_progress = nextProgress;
  }
  if (body.showInPortfolio !== undefined) updates.show_in_portfolio = body.showInPortfolio;
  if (body.published !== undefined) {
    // Publicar exige el mínimo de lib/publish-readiness — el mismo que
    // muestra el panel. Se valida acá además de en el botón para que no
    // haya forma de dejar en línea un sitio roto (otra pantalla, a mano).
    if (body.published) {
      const { data: row } = await supabase.from('projects').select('slug, company_id').eq('id', projectId).maybeSingle();
      // Una prueba vencida no puede dejar sitios en línea (despublicar siempre se puede).
      if (row?.company_id) {
        const { data: viva } = await supabase.rpc('company_is_live', { p_company_id: row.company_id });
        if (viva === false) return NextResponse.json({ error: TRIAL_PUBLISH_ERROR }, { status: 409 });
      }
      const project = row ? await getProjectBySlug(row.slug) : undefined;
      if (!project) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
      const typeConfig = getProjectTypeConfig(project.projectType, body.saleMode ?? project.saleMode);
      const readiness = getPublishReadiness(
        { ...project, name: body.name ?? project.name },
        typeConfig
      );
      if (!readiness.canPublish) {
        return NextResponse.json(
          { error: `Todavía no se puede publicar. ${describeMissing(readiness.missing)}`, missing: readiness.missing },
          { status: 422 }
        );
      }
    }
    updates.published = body.published;
  }
  updates.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from('projects')
    .update(updates)
    .eq('id', projectId)
    .select()
    .single();

  // Carrera entre el chequeo de arriba y el update: la constraint unique decide.
  if (error?.code === '23505' && body.slug !== undefined) return NextResponse.json({ error: 'Ese link ya lo usa otro proyecto. Probá con otro.' }, { status: 409 });
  // 42501: lo rechazó el trigger guard_project_owner_fields (o RLS) — un
  // permiso que cambió entre el chequeo de arriba y el update. No es un 500.
  if (error?.code === '42501') {
    // El trigger guard_project_owner_fields rechaza publicar con la prueba vencida.
    if (error.message?.includes('PRUEBA_VENCIDA')) return NextResponse.json({ error: TRIAL_PUBLISH_ERROR }, { status: 409 });
    return NextResponse.json({ error: 'No tenés permiso para hacer este cambio en el proyecto.' }, { status: 403 });
  }
  if (error) return serverError(error);
  if (previousSlug) revalidateProjectBySlug(previousSlug);
  // Pin movido: los tiempos guardados se midieron desde el lugar viejo. Se
  // vacían y el editor de Ubicación los recalcula solo al montarse. Si esto
  // falla el proyecto igual quedó guardado: solo se loguea.
  // Sin pin previo no hay tiempos calculados que invalidar: los que haya
  // se cargaron a mano y se respetan.
  if (previousCoords && previousCoords.latitude != null && previousCoords.longitude != null) {
    const moved =
      (body.latitude !== undefined && body.latitude !== previousCoords.latitude) ||
      (body.longitude !== undefined && body.longitude !== previousCoords.longitude);
    if (moved) {
      const { error: poiErr } = await supabase
        .from('points_of_interest')
        .update({ drive_minutes: null, walk_minutes: null, bike_minutes: null })
        .eq('project_id', projectId);
      if (poiErr) console.error('[project PATCH] No se pudieron limpiar los tiempos de los POIs:', poiErr);
    }
  }
  // Recién con el guardado hecho: si el borrado falla queda un archivo suelto,
  // no un avance perdido. Nunca lanza.
  if (body.constructionProgress !== undefined && previousProgress) {
    await removeOrphanedMedia(progressMediaUrls(previousProgress), nextProgress ? progressMediaUrls(nextProgress) : [], { bucket: 'project-media', folder: 'construction' });
  }
  return NextResponse.json(data);
}

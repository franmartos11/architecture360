import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SECTION_REGISTRY, isSectionAvailable, computeEmptySectionKeys, type SectionKey } from '@/lib/project-sections';
import { getProjectTypeConfig } from '@/lib/project-types';
import { resolveActiveProjectId } from '@/lib/supabase/require-project-access';
import { hasRole } from '@/lib/project-roles';
import { companyRoleToProjectRole } from '@/lib/company-roles';
import { getWorkingCompany } from '@/lib/company/server';
import { getActiveDomains } from '@/lib/project-domains';

// Columnas del listado. owner_id sirve para distinguir "los que creé".
const PROJECT_COLUMNS = 'id, slug, name, description, location, masterplan_image, project_type, sale_mode, show_in_portfolio, published, process_gallery, before_after, created_at, updated_at, owner_id';

// Secciones "de contenido" — las únicas que computeEmptySectionKeys sabe
// evaluar (calculadora/contacto son toggles de configuración, no algo que
// se "carga", así que no cuentan para el progreso de una tarjeta).
const CONTENT_SECTION_KEYS: SectionKey[] = ['about', 'before_after', 'process', 'team', 'amenities', 'masterplan', 'typologies', 'location'];

/**
 * Los proyectos de la empresa de la cuenta logueada, cada uno con el rol que le da
 * su rol en la empresa, para "Mis proyectos", más cuál está activo y los datos de
 * cupo de la empresa. Lo usan la ruta GET /api/admin/projects y la página de
 * Proyectos (servidor). `supabase` es el cliente de sesión (la RLS acota lo que
 * se lee). Tira el error de la base.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadProjects(supabase: SupabaseClient<any, any, any>) {
  // En modo soporte, los de la empresa de la sesión (la base da el acceso).
  const mine = await getWorkingCompany();
  const company = mine?.company ?? null;
  if (!company) return { projects: [], activeProjectId: null, company: null };
  const companyInfo = (projectCount: number) => ({
    name: company.name,
    maxProjects: company.maxProjects,
    projectCount,
    role: company.role,
    ...(mine?.support ? { support: true } : {}),
  });
  // Defensivo: el proxy no deja llegar acá a una empresa sin aprobar.
  if (company.status !== 'approved' && !mine?.support) {
    return { projects: [], activeProjectId: null, company: companyInfo(0) };
  }

  const { data: companyProjects, error } = await supabase.from('projects').select(PROJECT_COLUMNS).eq('company_id', company.id);
  if (error) throw error;

  const role = companyRoleToProjectRole(company.role);
  const data = (companyProjects ?? [])
    .map(p => ({ ...p, role }))
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));

  const projectIds = data.map(p => p.id);
  // Los leads solo los ve el gestor o más (RLS); para el resto no se consultan.
  const leadProjectIds = data.filter(p => hasRole(p.role, 'gestor')).map(p => p.id);
  const pendingLeadsByProject = new Map<string, number>();
  const commentsByProject = new Map<string, number>();
  // Para el progreso ("N de M secciones listas") de cada tarjeta — mismo
  // criterio que computeEmptySectionKeys ya usa para UN proyecto en
  // /admin/sitio, ahora en lotes agrupados por project_id para no pagar
  // un fetch pesado por cada proyecto de la lista.
  const unitsByProject = new Map<string, number>();
  const amenitiesByProject = new Map<string, number>();
  const aerialByProject = new Map<string, number>();
  const poiWithImageByProject = new Map<string, number>();
  const collaboratorsByProject = new Map<string, number>();

  if (projectIds.length > 0) {
    const [
      { data: pendingLeads },
      { data: comments },
      { data: buildings },
      { data: amenities },
      { data: aerialSlides },
      { data: pois },
      { data: collaborators },
    ] = await Promise.all([
      leadProjectIds.length > 0
        ? supabase.from('leads').select('project_id').in('project_id', leadProjectIds).eq('status', 'nuevo').is('discarded_at', null)
        : Promise.resolve({ data: [] as { project_id: string | null }[] }),
      supabase.from('project_comments').select('project_id').in('project_id', projectIds),
      supabase.from('buildings').select('id, project_id').in('project_id', projectIds),
      supabase.from('amenities').select('project_id').in('project_id', projectIds),
      supabase.from('aerial_slides').select('project_id').in('project_id', projectIds),
      supabase.from('points_of_interest').select('project_id, image').in('project_id', projectIds),
      supabase.from('project_collaborators').select('project_id').in('project_id', projectIds).eq('status', 'accepted'),
    ]);

    for (const l of (pendingLeads ?? [])) {
      if (l.project_id) pendingLeadsByProject.set(l.project_id, (pendingLeadsByProject.get(l.project_id) ?? 0) + 1);
    }
    for (const c of (comments ?? [])) {
      commentsByProject.set(c.project_id, (commentsByProject.get(c.project_id) ?? 0) + 1);
    }
    for (const a of (amenities ?? [])) {
      amenitiesByProject.set(a.project_id, (amenitiesByProject.get(a.project_id) ?? 0) + 1);
    }
    for (const s of (aerialSlides ?? [])) {
      aerialByProject.set(s.project_id, (aerialByProject.get(s.project_id) ?? 0) + 1);
    }
    for (const poi of (pois ?? [])) {
      if (poi.image) poiWithImageByProject.set(poi.project_id, (poiWithImageByProject.get(poi.project_id) ?? 0) + 1);
    }
    for (const c of (collaborators ?? [])) {
      collaboratorsByProject.set(c.project_id, (collaboratorsByProject.get(c.project_id) ?? 0) + 1);
    }

    // units cuelga de floors, que cuelga de buildings — la única cadena de
    // dependencia real acá, igual que en data/project-repository.ts.
    const buildingIds = (buildings ?? []).map(b => b.id);
    const projectIdByBuilding = new Map((buildings ?? []).map(b => [b.id, b.project_id as string]));
    if (buildingIds.length > 0) {
      const { data: floors } = await supabase.from('floors').select('id, building_id').in('building_id', buildingIds);
      const floorIds = (floors ?? []).map(f => f.id);
      const buildingIdByFloor = new Map((floors ?? []).map(f => [f.id, f.building_id as string]));
      if (floorIds.length > 0) {
        const { data: units } = await supabase.from('units').select('floor_id').in('floor_id', floorIds);
        for (const u of (units ?? [])) {
          const buildingId = buildingIdByFloor.get(u.floor_id);
          const projectId = buildingId ? projectIdByBuilding.get(buildingId) : undefined;
          if (projectId) unitsByProject.set(projectId, (unitsByProject.get(projectId) ?? 0) + 1);
        }
      }
    }
  }

  // Dominio propio activo de cada proyecto (para que "Ver sitio público" lleve ahí).
  const activeDomains = await getActiveDomains(supabase, projectIds);

  const projects = data.map(p => {
    const typeConfig = getProjectTypeConfig(p.project_type, p.sale_mode);
    const availableContentKeys = SECTION_REGISTRY
      .map(s => s.key)
      .filter(key => CONTENT_SECTION_KEYS.includes(key) && isSectionAvailable(key, typeConfig));
    const emptyKeys = computeEmptySectionKeys({
      description: p.description ?? '',
      beforeAfter: p.before_after ?? [],
      processGallery: p.process_gallery ?? [],
      collaborators: collaboratorsByProject.has(p.id) ? [{}] : [],
      amenities: amenitiesByProject.has(p.id) ? [{}] : [],
      pointsOfInterest: poiWithImageByProject.has(p.id) ? [{ image: 'x' }] : [],
      units: unitsByProject.has(p.id) ? [{}] : [],
      aerialSlides: aerialByProject.has(p.id) ? [{}] : [],
    });
    const total = availableContentKeys.length;
    const missingKeys = availableContentKeys.filter(key => emptyKeys.has(key));
    const done = total - missingKeys.length;
    // "Falta: Portada y Equipo" en la tarjeta: la portada (lo único que
    // bloquea publicar además del nombre) primero, después las secciones vacías.
    const sectionLabel = (key: SectionKey) =>
      key === 'masterplan' && !typeConfig.hasUnitStep ? 'Vista frontal' : (SECTION_REGISTRY.find(s => s.key === key)?.label ?? key);
    const missing = [
      ...(p.masterplan_image ? [] : ['Portada']),
      ...missingKeys.map(sectionLabel),
    ];

    return {
      ...p,
      customDomain: activeDomains.get(p.id) ?? null,
      pendingLeadsCount: pendingLeadsByProject.get(p.id) ?? 0,
      commentsCount: commentsByProject.get(p.id) ?? 0,
      unitsCount: unitsByProject.get(p.id) ?? 0,
      progress: { done, total },
      missing,
    };
  });

  const activeProjectId = await resolveActiveProjectId();
  return { projects, activeProjectId, company: companyInfo(projects.length) };
}

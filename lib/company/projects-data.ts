import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SECTION_REGISTRY, isSectionAvailable, computeEmptySectionKeys, type SectionKey } from '@/lib/project-sections';
import { getProjectTypeConfig } from '@/lib/project-types';
import { resolveActiveProjectId } from '@/lib/supabase/require-project-access';
import { hasRole } from '@/lib/project-roles';
import { companyRoleToProjectRole } from '@/lib/company-roles';
import { getWorkingCompany } from '@/lib/company/server';
import { getActiveDomains } from '@/lib/project-domains';
import { fetchAll } from '@/lib/supabase/fetch-all';

// El proyecto de una unidad leída con floors!inner(buildings!inner(project_id)):
// PostgREST lo anida como objeto (muchos a uno), pero sin tipos generados el
// cliente lo infiere como lista; acá se aceptan las dos formas.
function proyectoDeUnidad(floors: unknown): string | null {
  const uno = <T,>(x: T | T[] | null | undefined) => (Array.isArray(x) ? x[0] : x) ?? null;
  const floor = uno(floors as { buildings?: unknown } | { buildings?: unknown }[] | null);
  const building = uno(floor?.buildings as { project_id?: string } | { project_id?: string }[] | null);
  return building?.project_id ?? null;
}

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
  // Para el progreso ("N de M secciones listas") de cada tarjeta — mismo
  // criterio que computeEmptySectionKeys ya usa para UN proyecto en
  // /admin/sitio, en lotes por project_id. Todo con fetchAll: PostgREST corta
  // en 1000 filas y una empresa grande pasa ese número (unidades, sobre todo).
  const pendingLeadsByProject = new Map<string, number>();
  const unitsByProject = new Map<string, number>();
  const amenitiesByProject = new Set<string>();
  const aerialByProject = new Set<string>();
  const poiWithImageByProject = new Set<string>();
  const collaboratorsByProject = new Set<string>();
  const contar = (m: Map<string, number>, id: string | null | undefined) => { if (id) m.set(id, (m.get(id) ?? 0) + 1); };

  if (projectIds.length > 0) {
    const [pendingLeads, amenities, aerialSlides, pois, collaborators, units] = await Promise.all([
      leadProjectIds.length > 0
        ? fetchAll<{ project_id: string | null }>((from, to) => supabase.from('leads').select('id, project_id').in('project_id', leadProjectIds).eq('status', 'nuevo').is('discarded_at', null).order('id').range(from, to))
        : Promise.resolve([]),
      fetchAll<{ project_id: string }>((from, to) => supabase.from('amenities').select('id, project_id').in('project_id', projectIds).order('id').range(from, to)),
      fetchAll<{ project_id: string }>((from, to) => supabase.from('aerial_slides').select('id, project_id').in('project_id', projectIds).order('id').range(from, to)),
      fetchAll<{ project_id: string }>((from, to) => supabase.from('points_of_interest').select('id, project_id').in('project_id', projectIds).not('image', 'is', null).neq('image', '').order('id').range(from, to)),
      fetchAll<{ project_id: string }>((from, to) => supabase.from('project_collaborators').select('id, project_id').in('project_id', projectIds).eq('status', 'accepted').order('id').range(from, to)),
      // units cuelga de floors, que cuelga de buildings: una sola consulta con
      // el proyecto anidado, en vez de listar pisos y pasar sus ids por la URL.
      fetchAll<{ floors: unknown }>((from, to) => supabase.from('units')
        .select('id, floors!inner(buildings!inner(project_id))')
        .in('floors.buildings.project_id', projectIds)
        .order('id').range(from, to)),
    ]);

    for (const l of pendingLeads) contar(pendingLeadsByProject, l.project_id);
    for (const u of units) contar(unitsByProject, proyectoDeUnidad(u.floors));
    for (const a of amenities) amenitiesByProject.add(a.project_id);
    for (const s of aerialSlides) aerialByProject.add(s.project_id);
    for (const poi of pois) poiWithImageByProject.add(poi.project_id);
    for (const c of collaborators) collaboratorsByProject.add(c.project_id);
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
      unitsCount: unitsByProject.get(p.id) ?? 0,
      progress: { done, total },
      missing,
    };
  });

  const activeProjectId = await resolveActiveProjectId();
  return { projects, activeProjectId, company: companyInfo(projects.length) };
}

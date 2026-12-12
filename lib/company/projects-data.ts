import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SECTION_REGISTRY, isSectionAvailable, computeEmptySectionKeys, type SectionKey } from '@/lib/project-sections';
import { getProjectTypeConfig } from '@/lib/project-types';
import { resolveActiveProjectId } from '@/lib/supabase/require-project-access';
import { hasRole } from '@/lib/project-roles';
import { companyRoleToProjectRole } from '@/lib/company-roles';
import { getWorkingCompany } from '@/lib/company/server';
import { companyCanEdit, companyIsLive } from '@/lib/trial';
import { getActiveDomains } from '@/lib/project-domains';
import { EMPTY_STATS, loadProjectStats } from '@/lib/company/project-stats';
import { getPublishReadiness } from '@/lib/publish-readiness';
import { loadPendingQuotaRequest, type QuotaRequest } from '@/lib/company/quota-request';
import { loadPrimerosPasos } from '@/lib/company/primeros-pasos-data';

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
  // En prueba: si venció y si ya pidió seguir (pasar a cliente). Con eso la
  // pantalla cambia "Pedir más proyectos" por "Quiero seguir".
  const isTrial = company.status === 'trial';
  const companyInfo = (projectCount: number, trialPending = false) => ({
    name: company.name,
    maxProjects: company.maxProjects,
    projectCount,
    role: company.role,
    ...(mine?.support ? { support: true } : {}),
    ...(isTrial ? { trial: { expired: !companyIsLive(company.status, company.trialEndsAt, new Date()), pending: trialPending } } : {}),
  });
  // Defensivo: el proxy no deja llegar acá a una empresa sin aprobar.
  if (!companyCanEdit(company.status) && !mine?.support) {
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
  // Conteos de cada tarjeta (unidades, consultas nuevas, progreso) en una sola
  // llamada que cuenta en la base; en paralelo, los dominios propios activos
  // (para que "Ver sitio público" lleve ahí) y el proyecto abierto.
  // Con el cupo lleno, el administrador ve "Pedir más proyectos" (o "Pedido enviado"):
  // el pedido pendiente viene con la lista, sin un pedido aparte al abrir la ventana.
  // Una prueba no pide cupo: pide pasar a cliente, y ese pedido se mira siempre (vencida o no).
  const adminPropio = company.role === 'administrador' && !mine?.support;
  const conPedido = adminPropio && !isTrial && data.length >= company.maxProjects;
  const conPedidoSeguir = adminPropio && isTrial;
  const [stats, activeDomains, activeProjectId, quotaRequest, pedidoSeguir] = await Promise.all([
    loadProjectStats(supabase, projectIds, leadProjectIds),
    getActiveDomains(supabase, projectIds),
    resolveActiveProjectId(),
    conPedido
      ? loadPendingQuotaRequest(company.id).catch((e) => { console.error('[loadProjects] pedido de cupo', e); return null; })
      : Promise.resolve(null as QuotaRequest | null),
    conPedidoSeguir
      ? loadPendingQuotaRequest(company.id, 'pasar_a_cliente').catch((e) => { console.error('[loadProjects] pedido de pasar a cliente', e); return null; })
      : Promise.resolve(null as QuotaRequest | null),
  ]);

  const projects = data.map(p => {
    const st = stats.get(p.id) ?? EMPTY_STATS;
    const typeConfig = getProjectTypeConfig(p.project_type, p.sale_mode);
    const availableContentKeys = SECTION_REGISTRY
      .map(s => s.key)
      .filter(key => CONTENT_SECTION_KEYS.includes(key) && isSectionAvailable(key, typeConfig));
    const emptyKeys = computeEmptySectionKeys({
      description: p.description ?? '',
      beforeAfter: p.before_after ?? [],
      processGallery: p.process_gallery ?? [],
      collaborators: st.hasCollaborators ? [{}] : [],
      amenities: st.hasAmenities ? [{}] : [],
      pointsOfInterest: st.hasPoiImage ? [{ image: 'x' }] : [],
      units: st.units > 0 ? [{}] : [],
      aerialSlides: st.hasAerial ? [{}] : [],
    });
    const missingKeys = availableContentKeys.filter(key => emptyKeys.has(key));
    // "Falta: Portada y Equipo" en la tarjeta: la portada primero, después las secciones
    // vacías. La portada cuenta en el progreso: sin ella el anillo no llega a listo.
    const sectionLabel = (key: SectionKey) =>
      key === 'masterplan' && !typeConfig.hasUnitStep ? 'Vista frontal' : (SECTION_REGISTRY.find(s => s.key === key)?.label ?? key);
    const missing = [
      ...(p.masterplan_image ? [] : ['Portada']),
      ...missingKeys.map(sectionLabel),
    ];
    const total = availableContentKeys.length + 1;
    // Lo mínimo para publicar, con la misma regla que el botón "Publicar" del panel
    // (las unidades cuelgan de un edificio: con alguna, también hay edificio).
    const conUnidades = st.units > 0 ? [{}] : [];
    const publishMissing = getPublishReadiness(
      { name: p.name ?? '', masterplanImage: p.masterplan_image, aerialSlides: st.hasAerial ? [{}] : [], buildings: conUnidades, units: conUnidades },
      typeConfig,
    ).missing;

    // "Editado hace…": lo último que se tocó, el proyecto o algo que cuelga de él.
    const editado = st.editedAt && Date.parse(st.editedAt) > (Date.parse(p.updated_at ?? '') || 0) ? st.editedAt : p.updated_at;

    // Solo lo que usan la tarjeta y Portfolio (show_in_portfolio, owner_id): la
    // descripción y las galerías se leen para saber si están vacías, no viajan.
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      location: p.location,
      masterplan_image: p.masterplan_image,
      project_type: p.project_type,
      sale_mode: p.sale_mode,
      published: p.published,
      show_in_portfolio: p.show_in_portfolio,
      owner_id: p.owner_id,
      updated_at: editado,
      role: p.role,
      customDomain: activeDomains.get(p.id) ?? null,
      pendingLeadsCount: st.newLeads,
      overdueLeadsCount: st.overdueLeads,
      unitsCount: st.units,
      progress: { done: total - missing.length, total },
      missing,
      publishMissing,
    };
  });

  // La tarjeta de "Primeros pasos", con lo que esta lista ya calculó (publicado y lo mínimo para publicar).
  const primerosPasos = await loadPrimerosPasos(company, {
    support: !!mine?.support,
    projects: projects.map(p => ({ id: p.id, published: !!p.published, readiness: p.publishMissing.length === 0 })),
  });

  return { projects, activeProjectId, company: companyInfo(projects.length, !!pedidoSeguir), quotaRequest, primerosPasos };
}

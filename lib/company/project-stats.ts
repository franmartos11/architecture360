import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { weekBounds } from '@/lib/company-dashboard';

/** Lo que cada tarjeta de "Mis proyectos" necesita contar. */
export interface ProjectStats {
  units: number;
  newLeads: number;
  /** Consultas con el próximo paso vencido (cualquier etapa sin descartar, como el filtro de Consultas). */
  overdueLeads: number;
  hasAmenities: boolean;
  hasAerial: boolean;
  hasPoiImage: boolean;
  hasCollaborators: boolean;
  /** La última edición de lo que cuelga del proyecto (unidades, amenities…); null si no se sabe. */
  editedAt: string | null;
}

export const EMPTY_STATS: ProjectStats = { units: 0, newLeads: 0, overdueLeads: 0, hasAmenities: false, hasAerial: false, hasPoiImage: false, hasCollaborators: false, editedAt: null };

/** La función no está en la base (falta correr schema.sql). */
const sinFuncion = (code?: string) => code === 'PGRST202' || code === '42883';

interface StatsRow {
  project_id: string;
  units: number | string | null;
  new_leads: number | string | null;
  overdue_leads?: number | string | null;
  has_amenities: boolean | null;
  has_aerial: boolean | null;
  has_poi_image: boolean | null;
  has_collaborators: boolean | null;
  edited_at?: string | null;
}

/**
 * Conteos de las tarjetas, por proyecto. Una sola llamada a company_project_stats
 * (cuenta en la base, con el service role); `projectIds` son los que la sesión ya
 * leyó de su empresa y las consultas (nuevas y con el paso vencido) se cuentan
 * solo en `leadProjectIds` (gestor en adelante). Si la base todavía no tiene la
 * función, o falla, cae a leer las filas con la sesión y contarlas acá (la forma
 * de antes; ahí no se sabe la última edición).
 */
export async function loadProjectStats(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any, any, any>,
  projectIds: string[],
  leadProjectIds: string[],
): Promise<Map<string, ProjectStats>> {
  const out = new Map<string, ProjectStats>();
  if (projectIds.length === 0) return out;
  // Hoy en Argentina, como lo cuentan Consultas y Equipo: el número coincide al entrar.
  const today = weekBounds(new Date()).today;

  try {
    const { data, error } = await createAdminClient().rpc('company_project_stats', { p_project_ids: projectIds, p_lead_project_ids: leadProjectIds, p_today: today });
    if (!error) {
      for (const r of (data ?? []) as StatsRow[]) {
        out.set(r.project_id, {
          units: Number(r.units) || 0,
          newLeads: Number(r.new_leads) || 0,
          overdueLeads: Number(r.overdue_leads) || 0,
          hasAmenities: !!r.has_amenities,
          hasAerial: !!r.has_aerial,
          hasPoiImage: !!r.has_poi_image,
          hasCollaborators: !!r.has_collaborators,
          editedAt: r.edited_at ?? null,
        });
      }
      return out;
    }
    if (!sinFuncion(error.code)) console.error('[loadProjectStats] company_project_stats', error);
  } catch (e) {
    console.error('[loadProjectStats] company_project_stats', e);
  }

  return loadProjectStatsFromRows(supabase, projectIds, leadProjectIds, today);
}

// El proyecto de una unidad leída con floors!inner(buildings!inner(project_id)):
// PostgREST lo anida como objeto (muchos a uno), pero sin tipos generados el
// cliente lo infiere como lista; acá se aceptan las dos formas.
function proyectoDeUnidad(floors: unknown): string | null {
  const uno = <T,>(x: T | T[] | null | undefined) => (Array.isArray(x) ? x[0] : x) ?? null;
  const floor = uno(floors as { buildings?: unknown } | { buildings?: unknown }[] | null);
  const building = uno(floor?.buildings as { project_id?: string } | { project_id?: string }[] | null);
  return building?.project_id ?? null;
}

/** La forma de antes: baja las filas con la sesión (con fetchAll, PostgREST corta en 1000) y cuenta acá. */
async function loadProjectStatsFromRows(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any, any, any>,
  projectIds: string[],
  leadProjectIds: string[],
  today: string,
): Promise<Map<string, ProjectStats>> {
  const out = new Map<string, ProjectStats>();
  const of = (id: string | null | undefined) => {
    if (!id) return null;
    if (!out.has(id)) out.set(id, { ...EMPTY_STATS });
    return out.get(id)!;
  };

  const [pendingLeads, overdueLeads, amenities, aerialSlides, pois, collaborators, units] = await Promise.all([
    leadProjectIds.length > 0
      ? fetchAll<{ project_id: string | null }>((from, to) => supabase.from('leads').select('id, project_id').in('project_id', leadProjectIds).eq('status', 'nuevo').is('discarded_at', null).order('id').range(from, to))
      : Promise.resolve([]),
    leadProjectIds.length > 0
      ? fetchAll<{ project_id: string | null }>((from, to) => supabase.from('leads').select('id, project_id').in('project_id', leadProjectIds).lt('next_step_at', today).is('discarded_at', null).order('id').range(from, to))
      : Promise.resolve([]),
    fetchAll<{ project_id: string }>((from, to) => supabase.from('amenities').select('id, project_id').in('project_id', projectIds).order('id').range(from, to)),
    fetchAll<{ project_id: string }>((from, to) => supabase.from('aerial_slides').select('id, project_id').in('project_id', projectIds).order('id').range(from, to)),
    fetchAll<{ project_id: string }>((from, to) => supabase.from('points_of_interest').select('id, project_id').in('project_id', projectIds).not('image', 'is', null).neq('image', '').order('id').range(from, to)),
    fetchAll<{ project_id: string }>((from, to) => supabase.from('project_collaborators').select('id, project_id').in('project_id', projectIds).eq('status', 'accepted').order('id').range(from, to)),
    // units cuelga de floors, que cuelga de buildings: una sola consulta con el proyecto anidado.
    fetchAll<{ floors: unknown }>((from, to) => supabase.from('units')
      .select('id, floors!inner(buildings!inner(project_id))')
      .in('floors.buildings.project_id', projectIds)
      .order('id').range(from, to)),
  ]);

  for (const l of pendingLeads) { const s = of(l.project_id); if (s) s.newLeads += 1; }
  for (const l of overdueLeads) { const s = of(l.project_id); if (s) s.overdueLeads += 1; }
  for (const u of units) { const s = of(proyectoDeUnidad(u.floors)); if (s) s.units += 1; }
  for (const a of amenities) { const s = of(a.project_id); if (s) s.hasAmenities = true; }
  for (const x of aerialSlides) { const s = of(x.project_id); if (s) s.hasAerial = true; }
  for (const p of pois) { const s = of(p.project_id); if (s) s.hasPoiImage = true; }
  for (const c of collaborators) { const s = of(c.project_id); if (s) s.hasCollaborators = true; }
  return out;
}

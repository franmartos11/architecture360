import { NextResponse } from 'next/server';
import { getMyCompany } from '@/lib/company/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';
import { parseRange, rangeSince } from '@/lib/analytics/metrics';
import { buildCompanyDashboard } from '@/lib/company-dashboard';

const PAGE = 1000;
const LIST = 8;

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

// Trae todas las filas de a 1000 (PostgREST corta en 1000 por pedido).
async function fetchAll<T>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

// Tablero de la empresa para administradores y gestores: consultas, visitas,
// visitantes y unidades de todos sus proyectos. ?range=7|30|all (default 30).
// Spec: docs/superpowers/specs/2026-12-09-tablero-empresa-design.md
export async function GET(request: Request) {
  const mine = await getMyCompany();
  if (!mine) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const company = mine.company;
  if (!company || company.status !== 'approved' || (company.role !== 'administrador' && company.role !== 'gestor')) {
    return NextResponse.json({ error: 'El tablero es para administradores y gestores de la empresa.' }, { status: 403 });
  }

  const range = parseRange(new URL(request.url).searchParams.get('range'));
  const since = rangeSince(range, Date.now());
  const nowIso = new Date().toISOString();

  // Service role, siempre acotado a los proyectos de la empresa de quien pide.
  const admin = createAdminClient();

  try {
    const { data: projectRows, error: projectsError } = await admin
      .from('projects')
      .select('id, name, slug, published')
      .eq('company_id', company.id)
      .order('name', { ascending: true });
    if (projectsError) throw projectsError;
    const projects = (projectRows ?? []).map((p) => ({
      id: p.id as string,
      name: p.name as string,
      slug: p.slug as string,
      published: p.published !== false,
    }));
    const ids = projects.map((p) => p.id);
    const nameOf = new Map(projects.map((p) => [p.id, p.name]));

    const base = {
      range,
      company: { name: company.name, maxProjects: company.maxProjects, projectCount: projects.length },
    };
    if (ids.length === 0) {
      return NextResponse.json({
        ...base,
        ...buildCompanyDashboard({ projects, visitorsByProject: new Map(), leadsInRange: [], uncontacted: [], upcomingVisits: [], visitsDone: 0, units: [] }),
        attention: [],
        upcoming: [],
      });
    }

    // Visitantes: la función de métricas de cada proyecto, con la sesión (exige gestor en adelante).
    const supabase = await createClient();
    const visitorsPromise = Promise.all(
      ids.map(async (id) => {
        const { data, error } = await supabase.rpc('site_metrics_summary', { p_project_id: id, p_since: since });
        if (error) throw error;
        return [id, Number((data as { visitors?: unknown } | null)?.visitors) || 0] as const;
      }),
    );

    const [
      visitors,
      leadsInRange,
      uncontacted,
      attentionRes,
      upcomingVisits,
      upcomingRes,
      visitsDoneRes,
      buildingsRes,
    ] = await Promise.all([
      visitorsPromise,
      fetchAll<{ project_id: string; status: string | null }>((from, to) =>
        admin.from('leads').select('project_id, status').in('project_id', ids).gte('created_at', since).order('created_at').range(from, to),
      ),
      fetchAll<{ project_id: string }>((from, to) =>
        admin.from('leads').select('project_id').in('project_id', ids).eq('status', 'nuevo').order('created_at').range(from, to),
      ),
      admin
        .from('leads')
        .select('id, project_id, name, unit_name, source, created_at')
        .in('project_id', ids)
        .eq('status', 'nuevo')
        .order('created_at', { ascending: false })
        .limit(LIST),
      fetchAll<{ project_id: string }>((from, to) =>
        admin.from('wa_visitas').select('project_id').in('project_id', ids).in('estado', ['agendada', 'confirmada']).gte('fin', nowIso).order('inicio').range(from, to),
      ),
      admin
        .from('wa_visitas')
        .select('id, project_id, nombre, inicio, estado')
        .in('project_id', ids)
        .in('estado', ['agendada', 'confirmada'])
        .gte('fin', nowIso)
        .order('inicio', { ascending: true })
        .limit(LIST),
      admin
        .from('wa_visitas')
        .select('id', { count: 'exact', head: true })
        .in('project_id', ids)
        .eq('estado', 'realizada')
        .gte('inicio', since),
      admin.from('buildings').select('id, project_id').in('project_id', ids),
    ]);
    for (const r of [attentionRes, upcomingRes, visitsDoneRes, buildingsRes]) if (r.error) throw r.error;

    // Unidades: cuelgan de floors, que cuelgan de buildings.
    const projectOfBuilding = new Map((buildingsRes.data ?? []).map((b) => [b.id as string, b.project_id as string]));
    let units: { projectId: string; status: string; price: number | null; currency: string | null }[] = [];
    if (projectOfBuilding.size > 0) {
      const floors = await fetchAll<{ id: string; building_id: string }>((from, to) =>
        admin.from('floors').select('id, building_id').in('building_id', [...projectOfBuilding.keys()]).order('id').range(from, to),
      );
      const projectOfFloor = new Map(floors.map((f) => [f.id, projectOfBuilding.get(f.building_id)]));
      if (projectOfFloor.size > 0) {
        const unitRows = await fetchAll<{ floor_id: string; status: string; price: number | null; currency: string | null }>((from, to) =>
          admin.from('units').select('floor_id, status, price, currency').in('floor_id', [...projectOfFloor.keys()]).order('id').range(from, to),
        );
        units = unitRows.flatMap((u) => {
          const projectId = projectOfFloor.get(u.floor_id);
          return projectId ? [{ projectId, status: u.status, price: u.price, currency: u.currency }] : [];
        });
      }
    }

    const numbers = buildCompanyDashboard({
      projects,
      visitorsByProject: new Map(visitors),
      leadsInRange,
      uncontacted,
      upcomingVisits,
      visitsDone: visitsDoneRes.count ?? 0,
      units,
    });

    return NextResponse.json({
      ...base,
      ...numbers,
      attention: (attentionRes.data ?? []).map((l) => ({
        id: l.id as string,
        projectId: l.project_id as string,
        projectName: nameOf.get(l.project_id as string) ?? '',
        name: (l.name as string | null) ?? null,
        unitName: (l.unit_name as string | null) ?? null,
        source: (l.source as string | null) ?? null,
        createdAt: l.created_at as string,
      })),
      upcoming: (upcomingRes.data ?? []).map((v) => ({
        id: v.id as string,
        projectId: v.project_id as string,
        projectName: nameOf.get(v.project_id as string) ?? '',
        name: (v.nombre as string | null) ?? null,
        start: v.inicio as string,
        status: v.estado as string,
      })),
    });
  } catch (e) {
    return serverError(e, 'No se pudo cargar el tablero.');
  }
}

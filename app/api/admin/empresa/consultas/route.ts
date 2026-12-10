import { NextResponse } from 'next/server';
import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';
import { LEAD_STAGES, type LeadStage } from '@/lib/company-dashboard';
import { escapeForOrIlike } from '@/lib/postgrest-search';

const LIMIT = 300;

type Counts = Record<'all' | LeadStage, number>;
const emptyCounts = (): Counts => ({ all: 0, nuevo: 0, contactado: 0, negociacion: 0, cerrado: 0 });

// Bandeja de consultas de todos los proyectos de la empresa (administradores y
// gestores). ?project=<id>&status=<etapa>&q=<texto>. Hasta 300, las más nuevas.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md
export async function GET(request: Request) {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;

  const params = new URL(request.url).searchParams;
  const projectId = params.get('project') || null;
  const status = params.get('status') || null;
  const q = escapeForOrIlike(params.get('q') ?? '');
  if (status && !(LEAD_STAGES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: 'Etapa inválida.' }, { status: 400 });
  }

  try {
    const projects = await companyProjects(access.working.company.id);
    if (projectId && !projects.some((p) => p.id === projectId)) {
      return NextResponse.json({ error: 'Proyecto no encontrado.' }, { status: 404 });
    }
    const projectsOut = projects.map((p) => ({ id: p.id, name: p.name }));
    if (projects.length === 0) {
      return NextResponse.json({ leads: [], counts: emptyCounts(), truncated: false, projects: projectsOut });
    }

    const ids = projectId ? [projectId] : projects.map((p) => p.id);
    const nameOf = new Map(projects.map((p) => [p.id, p.name]));
    const orFilter = q ? `name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%` : null;

    // Service role, siempre acotado a los proyectos de la empresa de quien pide.
    const admin = createAdminClient();

    let list = admin
      .from('leads')
      .select('id, project_id, name, email, phone, unit_name, source, status, created_at')
      .in('project_id', ids);
    if (status) list = list.eq('status', status);
    if (orFilter) list = list.or(orFilter);
    // Una de más para saber si se cortó.
    const listPromise = list.order('created_at', { ascending: false }).limit(LIMIT + 1);

    // Conteos: respetan proyecto y búsqueda, no la etapa; head counts, sin traer filas.
    const count = (stage: LeadStage | null) => {
      let c = admin.from('leads').select('id', { count: 'exact', head: true }).in('project_id', ids);
      if (stage) c = c.eq('status', stage);
      if (orFilter) c = c.or(orFilter);
      return c;
    };
    const [listRes, ...countRes] = await Promise.all([listPromise, count(null), ...LEAD_STAGES.map((s) => count(s))]);
    for (const r of [listRes, ...countRes]) if (r.error) throw r.error;

    const rows = listRes.data ?? [];
    const counts = emptyCounts();
    counts.all = countRes[0].count ?? 0;
    LEAD_STAGES.forEach((s, i) => { counts[s] = countRes[i + 1].count ?? 0; });

    return NextResponse.json({
      leads: rows.slice(0, LIMIT).map((l) => ({
        id: l.id as string,
        projectId: l.project_id as string,
        projectName: nameOf.get(l.project_id as string) ?? '',
        name: (l.name as string | null) ?? null,
        email: (l.email as string | null) ?? null,
        phone: (l.phone as string | null) ?? null,
        unitName: (l.unit_name as string | null) ?? null,
        source: (l.source as string | null) ?? null,
        status: (l.status as string | null) ?? 'nuevo',
        createdAt: l.created_at as string,
      })),
      counts,
      truncated: rows.length > LIMIT,
      projects: projectsOut,
    });
  } catch (e) {
    return serverError(e, 'No se pudieron cargar las consultas.');
  }
}

import { NextResponse } from 'next/server';
import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';

const LIMIT = 200;
const PAST_DAYS = 60;

// Agenda de visitas de todos los proyectos de la empresa (administradores y
// gestores). ?when=proximas|pasadas&project=<id>.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md
export async function GET(request: Request) {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;

  const params = new URL(request.url).searchParams;
  const projectId = params.get('project') || null;
  const when = params.get('when') ?? 'proximas';
  if (when !== 'proximas' && when !== 'pasadas') {
    return NextResponse.json({ error: 'Período inválido.' }, { status: 400 });
  }

  try {
    const projects = await companyProjects(access.working.company.id);
    if (projectId && !projects.some((p) => p.id === projectId)) {
      return NextResponse.json({ error: 'Proyecto no encontrado.' }, { status: 404 });
    }
    const projectsOut = projects.map((p) => ({ id: p.id, name: p.name }));
    if (projects.length === 0) return NextResponse.json({ visits: [], projects: projectsOut });

    const ids = projectId ? [projectId] : projects.map((p) => p.id);
    const nameOf = new Map(projects.map((p) => [p.id, p.name]));
    const now = new Date();

    // Service role, siempre acotado a los proyectos de la empresa de quien pide.
    let q = createAdminClient()
      .from('wa_visitas')
      .select('id, project_id, inicio, fin, nombre, telefono, notas, estado')
      .in('project_id', ids);
    if (when === 'proximas') {
      q = q.gte('fin', now.toISOString()).neq('estado', 'cancelada').order('inicio', { ascending: true });
    } else {
      const since = new Date(now.getTime() - PAST_DAYS * 86400000);
      q = q.lt('fin', now.toISOString()).gte('inicio', since.toISOString()).order('inicio', { ascending: false });
    }
    const { data, error } = await q.limit(LIMIT);
    if (error) throw error;

    return NextResponse.json({
      visits: (data ?? []).map((v) => ({
        id: v.id as string,
        projectId: v.project_id as string,
        projectName: nameOf.get(v.project_id as string) ?? '',
        name: (v.nombre as string | null) ?? null,
        phone: (v.telefono as string | null) ?? null,
        start: v.inicio as string,
        end: v.fin as string,
        status: v.estado as string,
        notes: (v.notas as string | null) ?? null,
      })),
      projects: projectsOut,
    });
  } catch (e) {
    return serverError(e, 'No se pudieron cargar las visitas.');
  }
}

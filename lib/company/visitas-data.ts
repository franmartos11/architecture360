import 'server-only';
import { companyProjects, type MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { parseDayRange } from '@/lib/visit-days';
import { CompanyDataError } from '@/lib/company/data-error';

const LIMIT = 200;
const PAST_DAYS = 60;
const SIN_VISITA_WINDOW = 60;
const SIN_VISITA_LIMIT = 30;

export interface CompanyVisit {
  id: string;
  projectId: string;
  projectName: string;
  name: string | null;
  phone: string | null;
  start: string;
  end: string;
  status: string;
  notes: string | null;
  /** Quién acompaña (administrador o gestor), si se eligió al agendar. */
  assignedTo: string | null;
  assignedName: string | null;
}

export interface VisitasData {
  visits: CompanyVisit[];
  projects: { id: string; name: string }[];
}

export interface SinVisitaLead {
  id: string;
  projectId: string;
  projectName: string;
  name: string | null;
  phone: string | null;
  unitName: string | null;
  createdAt: string;
}

type Param = string | null | undefined;

/**
 * Agenda de visitas de todos los proyectos de `company` (en modo soporte, la
 * atendida): lo que responde GET /api/admin/empresa/visitas, que también usa la
 * página para llegar con los datos. when=proximas|pasadas (por defecto
 * proximas), o desde/hasta (YYYY-MM-DD inclusivos, hora Argentina, máx. 42
 * días: la semana del calendario, de cualquier estado). project=<id> acota.
 * Un pedido inválido tira CompanyDataError (400/404) con el mensaje de la ruta.
 */
export async function loadVisitas(
  company: MyCompany,
  opts: { when?: Param; desde?: Param; hasta?: Param; project?: Param },
): Promise<VisitasData> {
  const projectId = opts.project || null;
  const when = opts.when ?? 'proximas';
  if (when !== 'proximas' && when !== 'pasadas') throw new CompanyDataError('Período inválido.', 400);

  const desde = opts.desde ?? null;
  const hasta = opts.hasta ?? null;
  let range: { from: string; to: string } | null = null;
  if (desde !== null || hasta !== null) {
    range = parseDayRange(desde, hasta);
    if (!range) throw new CompanyDataError('Rango de fechas inválido (máximo 42 días).', 400);
  }

  const projects = await companyProjects(company.id);
  if (projectId && !projects.some((p) => p.id === projectId)) throw new CompanyDataError('Proyecto no encontrado.', 404);
  const projectsOut = projects.map((p) => ({ id: p.id, name: p.name }));
  if (projects.length === 0) return { visits: [], projects: projectsOut };

  const ids = projectId ? [projectId] : projects.map((p) => p.id);
  const nameOf = new Map(projects.map((p) => [p.id, p.name]));
  const now = new Date();

  // Service role, siempre acotado a los proyectos de la empresa de quien pide.
  const admin = createAdminClient();
  let q = admin
    .from('wa_visitas')
    .select('id, project_id, inicio, fin, nombre, telefono, notas, estado, assigned_to')
    .in('project_id', ids);
  if (range) {
    q = q.gte('inicio', range.from).lte('inicio', range.to).order('inicio', { ascending: true });
  } else if (when === 'proximas') {
    q = q.gte('fin', now.toISOString()).neq('estado', 'cancelada').order('inicio', { ascending: true });
  } else {
    const since = new Date(now.getTime() - PAST_DAYS * 86400000);
    q = q.lt('fin', now.toISOString()).gte('inicio', since.toISOString()).order('inicio', { ascending: false });
  }
  const { data, error } = await q.limit(LIMIT);
  if (error) throw error;

  // Quién acompaña: el nombre del perfil, en una sola búsqueda.
  const assignedIds = [...new Set((data ?? []).map((v) => v.assigned_to as string | null).filter((id): id is string => !!id))];
  const nameOfUser = new Map<string, string>();
  if (assignedIds.length > 0) {
    const { data: profiles, error: profilesError } = await admin.from('profiles').select('id, display_name, handle').in('id', assignedIds);
    if (profilesError) throw profilesError;
    for (const p of profiles ?? []) {
      const name = ((p.display_name as string | null) || (p.handle as string | null) || '').trim();
      if (name) nameOfUser.set(p.id as string, name);
    }
  }

  return {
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
      assignedTo: (v.assigned_to as string | null) ?? null,
      assignedName: v.assigned_to ? (nameOfUser.get(v.assigned_to as string) ?? null) : null,
    })),
    projects: projectsOut,
  };
}

/**
 * "Consultas sin visita": las más nuevas de `company` (sin descartar ni cerradas)
 * que no tienen una visita próxima (agendada o confirmada, que no terminó). Lo
 * que responde GET /api/admin/empresa/visitas/sin-visita.
 */
export async function loadSinVisita(company: MyCompany): Promise<{ leads: SinVisitaLead[] }> {
  const projects = await companyProjects(company.id);
  if (projects.length === 0) return { leads: [] };
  const nameOf = new Map(projects.map((p) => [p.id, p.name]));

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('leads')
    .select('id, project_id, name, phone, unit_name, created_at')
    .in('project_id', projects.map((p) => p.id))
    .is('discarded_at', null)
    .neq('status', 'cerrado')
    .order('created_at', { ascending: false })
    .limit(SIN_VISITA_WINDOW);
  if (error) throw error;
  const leads = data ?? [];
  if (leads.length === 0) return { leads: [] };

  const upcoming = await admin
    .from('wa_visitas')
    .select('lead_id')
    .in('lead_id', leads.map((l) => l.id as string))
    .neq('estado', 'cancelada')
    .gte('fin', new Date().toISOString());
  if (upcoming.error) throw upcoming.error;
  const withVisit = new Set((upcoming.data ?? []).map((v) => v.lead_id as string));

  return {
    leads: leads
      .filter((l) => !withVisit.has(l.id as string))
      .slice(0, SIN_VISITA_LIMIT)
      .map((l) => ({
        id: l.id as string,
        projectId: l.project_id as string,
        projectName: nameOf.get(l.project_id as string) ?? '',
        name: (l.name as string | null) ?? null,
        phone: (l.phone as string | null) ?? null,
        unitName: (l.unit_name as string | null) ?? null,
        createdAt: l.created_at as string,
      })),
  };
}

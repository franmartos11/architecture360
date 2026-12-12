import 'server-only';
import type { MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadProjectStats } from '@/lib/company/project-stats';
import { getProjectTypeConfig } from '@/lib/project-types';
import { getPublishReadiness } from '@/lib/publish-readiness';
import { primerosPasos, type PrimerosPasos } from '@/lib/company/primeros-pasos';

/**
 * La tarjeta de "Primeros pasos" de la empresa, o null si no corresponde: no es
 * administrador, está en modo soporte, es anterior al corte, la ocultó o ya
 * terminó. Es un extra: si algo falla se registra y devuelve null, sin romper
 * la pantalla que la pide. `projects` trae lo que ya sabe quien llama; con
 * `readiness` en undefined se calcula acá (solo para los sin publicar).
 */
export async function loadPrimerosPasos(
  company: MyCompany,
  opts: { support: boolean; projects: { id: string; published: boolean; readiness?: boolean }[] | null },
): Promise<PrimerosPasos | null> {
  if (company.role !== 'administrador' || opts.support) return null;
  if (company.status !== 'trial' && company.status !== 'approved') return null;
  try {
    const admin = createAdminClient();
    const { data: row, error } = await admin
      .from('companies')
      .select('created_at, onboarding_hidden_at')
      .eq('id', company.id)
      .maybeSingle();
    if (error) throw error;
    if (!row) return null;
    const createdAt = row.created_at as string;
    const hiddenAt = (row.onboarding_hidden_at as string | null) ?? null;
    // Antes de pedir nada más: si no se va a mostrar, no se cuenta.
    if (primerosPasos({ createdAt, hiddenAt, status: company.status, projects: [], chatOn: false, botConnected: false, members: 1, invitations: 0 }) === null) return null;

    const projects = opts.projects ?? (await projectsWithReadiness(admin, company.id));
    const ids = projects.map((p) => p.id);
    const [bots, members, invitations] = await Promise.all([
      ids.length > 0 ? admin.from('wa_bots').select('estado, chat_web').in('project_id', ids) : Promise.resolve({ data: [], error: null }),
      admin.from('company_members').select('user_id', { count: 'exact', head: true }).eq('company_id', company.id),
      admin.from('company_invitations').select('id', { count: 'exact', head: true }).eq('company_id', company.id).eq('status', 'pending'),
    ]);
    for (const r of [bots, members, invitations]) if (r.error) throw r.error;
    const botRows = (bots.data ?? []) as { estado: string | null; chat_web: boolean | null }[];

    return primerosPasos({
      createdAt, hiddenAt, status: company.status,
      projects: projects.map((p) => ({ published: p.published, readiness: p.readiness ?? false })),
      chatOn: botRows.some((b) => b.chat_web === true),
      botConnected: botRows.some((b) => b.estado === 'conectado'),
      members: members.count ?? 0,
      invitations: invitations.count ?? 0,
    });
  } catch (e) {
    console.error('[primerosPasos]', e);
    return null;
  }
}

// Para quien no tiene los proyectos a mano (Tablero): los de la empresa con su
// regla de "lo mínimo para publicar"; los publicados ya la cumplen y no se miran.
async function projectsWithReadiness(admin: ReturnType<typeof createAdminClient>, companyId: string) {
  const { data, error } = await admin
    .from('projects')
    .select('id, name, published, masterplan_image, project_type, sale_mode')
    .eq('company_id', companyId);
  if (error) throw error;
  const rows = data ?? [];
  const pendientes = rows.filter((p) => p.published !== true);
  const stats = rows.some((p) => p.published === true) || pendientes.length === 0
    ? new Map()
    : await loadProjectStats(admin, pendientes.map((p) => p.id as string), []);
  return rows.map((p) => {
    if (p.published === true) return { id: p.id as string, published: true, readiness: true };
    const st = stats.get(p.id as string);
    const conUnidades = st && st.units > 0 ? [{}] : [];
    const readiness = getPublishReadiness(
      { name: (p.name as string) ?? '', masterplanImage: p.masterplan_image as string | null, aerialSlides: st?.hasAerial ? [{}] : [], buildings: conUnidades, units: conUnidades },
      getProjectTypeConfig(p.project_type, p.sale_mode),
    ).canPublish;
    return { id: p.id as string, published: false, readiness };
  });
}

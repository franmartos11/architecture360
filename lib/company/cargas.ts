import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { companyProjects } from '@/lib/company/server';
import { fetchAll } from '@/lib/supabase/fetch-all';

// Consultas de cada persona del equipo (la pantalla Equipo) y qué pasa con
// ellas cuando alguien deja de atenderlas (lo sacan o pasa a editor). Abiertas:
// las asignadas que no están descartadas ni cerradas. Service role, siempre
// acotado a los proyectos de la empresa.

export interface Carga {
  abiertas: number;
  /** De las abiertas, las que siguen en Nuevo. */
  sinResponder: number;
}

/** Por responsable, solo quien tiene alguna abierta. */
export async function loadCargas(companyId: string): Promise<Record<string, Carga>> {
  const ids = (await companyProjects(companyId)).map((p) => p.id);
  if (ids.length === 0) return {};
  const admin = createAdminClient();
  const rows = await fetchAll<{ assigned_to: string; status: string | null }>((from, to) =>
    admin.from('leads').select('assigned_to, status')
      .in('project_id', ids).is('discarded_at', null).not('assigned_to', 'is', null).neq('status', 'cerrado')
      .order('id').range(from, to),
  );
  const out: Record<string, Carga> = {};
  for (const r of rows) {
    const c = (out[r.assigned_to] ??= { abiertas: 0, sinResponder: 0 });
    c.abiertas += 1;
    if ((r.status ?? 'nuevo') === 'nuevo') c.sinResponder += 1;
  }
  return out;
}

/**
 * Pasa las consultas abiertas de `fromUser` a `toUser` (null: sin asignar) y
 * deja el cambio en el historial de cada una, a nombre de `actorId`. Devuelve
 * cuántas pasó. `toLabel` es el nombre que queda escrito en el historial.
 */
export async function reasignarConsultas(
  companyId: string,
  fromUser: string,
  toUser: string | null,
  actorId: string,
  toLabel: string,
): Promise<number> {
  const ids = (await companyProjects(companyId)).map((p) => p.id);
  if (ids.length === 0) return 0;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('leads')
    .update({ assigned_to: toUser })
    .in('project_id', ids).eq('assigned_to', fromUser).is('discarded_at', null).neq('status', 'cerrado')
    .select('id, project_id');
  if (error) throw error;
  const movidas = (data ?? []) as { id: string; project_id: string }[];
  if (movidas.length > 0) {
    const body = `Responsable: ${toUser ? toLabel : 'sin asignar'}`;
    const { error: e } = await admin.from('lead_events').insert(
      movidas.map((l) => ({ lead_id: l.id, project_id: l.project_id, user_id: actorId, kind: 'responsable', body })),
    );
    // Las consultas ya cambiaron de manos: un historial que no se pudo escribir se avisa en el log.
    if (e) console.error('[equipo] no se pudo anotar la reasignación en lead_events', e);
  }
  return movidas.length;
}

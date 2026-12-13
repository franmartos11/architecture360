import 'server-only';
import type { createAdminClient } from '@/lib/supabase/admin';
import { filasDeRespuesta, type Medida, type TiemposDeRespuesta } from '@/lib/response-times';

type Admin = ReturnType<typeof createAdminClient>;

/** La función no está en la base (falta correr schema.sql). */
export const sinFuncion = (code?: string) => code === 'PGRST202' || code === '42883';

/** Lo que el Tablero cuenta de cada período; cada fila vale por `n`. */
export interface ConteosPeriodo {
  /** Consultas del período (sin descartar) por proyecto, etapa y origen. */
  leads: { project_id: string; status: string | null; source: string | null; n: number }[];
  /** Sin responder (en Nuevo), de cualquier fecha, por proyecto y responsable. */
  uncontacted: { project_id: string; assigned_to: string | null; n: number }[];
  /** Visitas agendadas o confirmadas que todavía no terminaron, por proyecto. */
  upcomingVisits: { project_id: string; n: number }[];
  /** Unidades por proyecto y estado. */
  units: { projectId: string; status: string; n: number }[];
  /** Tiempo de respuesta del período, sin los nombres. */
  respuesta: TiemposDeRespuesta;
  /** Ventas cerradas en el período (cambios de etapa a Cerrado). */
  cerradas: number;
}

interface FilaConteo { kind: string; project_id: string; k1: string | null; k2: string | null; n: number | string }
interface FilaRespuestaBase { user_id: string | null; total: boolean; respondidas: number | string; mediana_ms: number | string | null; en_el_dia: number | string }

/** El cambio de etapa que cerró una venta (lib/lead-events.ts escribe "Etapa: X → Cerrado"). */
export const A_CERRADO = '%→ Cerrado';

/** Ventas que se cerraron en [desde, hasta): los cambios de etapa a Cerrado, solo la cuenta. */
export function countCierres(admin: Admin, ids: string[], desde: string, hasta: string) {
  return admin.from('lead_events').select('id', { count: 'exact', head: true }).in('project_id', ids).eq('kind', 'etapa').like('body', A_CERRADO).gte('created_at', desde).lt('created_at', hasta);
}

const num = (v: number | string | null | undefined) => Number(v) || 0;

/**
 * Los conteos del período, contados en la base: company_tablero_counts (consultas,
 * sin responder, visitas próximas, unidades y ventas cerradas, ya agrupadas) y company_response_times
 * (el tiempo de respuesta por persona). Antes se bajaban todas esas filas, y con
 * "Todo", todas las consultas y unidades de la empresa. null si la base todavía no
 * tiene las funciones o fallan: quien llama cuenta con las filas.
 */
export async function contarEnLaBase(admin: Admin, ids: string[], since: string, nowIso: string): Promise<ConteosPeriodo | null> {
  try {
    const [conteos, tiempos] = await Promise.all([
      admin.rpc('company_tablero_counts', { p_project_ids: ids, p_since: since, p_now: nowIso }),
      admin.rpc('company_response_times', { p_project_ids: ids, p_since: since }),
    ]);
    const error = conteos.error ?? tiempos.error;
    if (error) {
      if (!sinFuncion(error.code)) console.error('[tablero] conteos en la base', error);
      return null;
    }

    const out: ConteosPeriodo = { leads: [], uncontacted: [], upcomingVisits: [], units: [], respuesta: { filas: [], respondidas: 0, medianaMs: null }, cerradas: 0 };
    for (const r of (conteos.data ?? []) as FilaConteo[]) {
      const n = num(r.n);
      if (r.kind === 'consulta') out.leads.push({ project_id: r.project_id, status: r.k1, source: r.k2, n });
      else if (r.kind === 'sin_responder') out.uncontacted.push({ project_id: r.project_id, assigned_to: r.k1, n });
      else if (r.kind === 'visita') out.upcomingVisits.push({ project_id: r.project_id, n });
      else if (r.kind === 'unidad' && r.k1) out.units.push({ projectId: r.project_id, status: r.k1, n });
      else if (r.kind === 'cierre') out.cerradas += n;
    }

    // Una fila por persona y una con el total de la empresa (las del bot o de alguien
    // que ya no está, sin user_id, cuentan en el total pero no tienen fila).
    const medidas = new Map<string, Medida>();
    for (const r of (tiempos.data ?? []) as FilaRespuestaBase[]) {
      const medida = { respondidas: num(r.respondidas), medianaMs: r.mediana_ms === null ? null : num(r.mediana_ms), enElDia: num(r.en_el_dia) };
      if (r.total) out.respuesta = { filas: [], respondidas: medida.respondidas, medianaMs: medida.medianaMs };
      else if (r.user_id) medidas.set(r.user_id, medida);
    }
    out.respuesta.filas = filasDeRespuesta(medidas, out.uncontacted);
    return out;
  } catch (e) {
    console.error('[tablero] conteos en la base', e);
    return null;
  }
}

/**
 * Visitantes de cada proyecto en el período con una sola llamada a
 * company_site_visitors (antes, la función de métricas completa de cada proyecto,
 * una por proyecto, para usar solo los visitantes). null si la base todavía no la
 * tiene o falla: quien llama los pide proyecto por proyecto.
 */
export async function contarVisitantes(admin: Admin, ids: string[], since: string): Promise<Map<string, number> | null> {
  try {
    const { data, error } = await admin.rpc('company_site_visitors', { p_project_ids: ids, p_since: since });
    if (error) {
      if (!sinFuncion(error.code)) console.error('[tablero] visitantes en la base', error);
      return null;
    }
    const out = new Map<string, number>(ids.map((id) => [id, 0]));
    for (const r of (data ?? []) as { project_id: string; visitors: number | string }[]) out.set(r.project_id, num(r.visitors));
    return out;
  } catch (e) {
    console.error('[tablero] visitantes en la base', e);
    return null;
  }
}

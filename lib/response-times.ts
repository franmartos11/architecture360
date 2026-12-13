// Tiempo de respuesta por persona (tablero de la empresa). La respuesta a una
// consulta es su primer cambio de etapa (lead_events de tipo "etapa": sale de
// Nuevo), y se le cuenta a quien lo hizo. Es lo que el panel sabe con certeza:
// escribirle por WhatsApp desde el teléfono no deja rastro hasta que alguien la
// pasa a Contactado (por eso Consultas lo ofrece después de escribirle).

export interface LeadLlegada { id: string; created_at: string }
export interface EventoEtapa { lead_id: string; user_id: string | null; created_at: string }
/** Las que siguen en Nuevo, con su responsable; con `n`, la fila vale por n (vienen contadas de la base). */
export interface Pendiente { assigned_to: string | null; n?: number }
/** Lo medido de una persona: cuántas respondió, su tiempo típico y cuántas en el día. */
export interface Medida { respondidas: number; medianaMs: number | null; enElDia: number }

export interface FilaRespuesta {
  /** null: las sin asignar (solo cuentan en "sin responder"). */
  userId: string | null;
  respondidas: number;
  /** Tiempo típico (mediana) en ms; null si no respondió ninguna. */
  medianaMs: number | null;
  /** Cuántas respondió dentro de las 24 h. */
  enElDia: number;
  /** Asignadas a esa persona que siguen en Nuevo (al día de hoy). */
  sinResponder: number;
}

export interface TiemposDeRespuesta {
  filas: FilaRespuesta[];
  respondidas: number;
  medianaMs: number | null;
}

const DIA_MS = 86_400_000;

function mediana(valores: number[]): number | null {
  if (valores.length === 0) return null;
  const v = [...valores].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * `leads`: las que llegaron en el período. `eventos`: cambios de etapa de esas
 * (en cualquier orden). `pendientes`: las que hoy siguen en Nuevo, con su
 * responsable. Las respondidas por el bot o por alguien que ya no está (sin
 * user_id) cuentan en el total pero no tienen fila.
 */
export function tiemposDeRespuesta(leads: LeadLlegada[], eventos: EventoEtapa[], pendientes: Pendiente[]): TiemposDeRespuesta {
  const llegada = new Map(leads.map((l) => [l.id, Date.parse(l.created_at)]));
  // El primer cambio de etapa de cada consulta.
  const primero = new Map<string, EventoEtapa>();
  for (const e of eventos) {
    if (!llegada.has(e.lead_id)) continue;
    const antes = primero.get(e.lead_id);
    if (!antes || e.created_at < antes.created_at) primero.set(e.lead_id, e);
  }

  const tiemposDe = new Map<string, number[]>();
  const todos: number[] = [];
  for (const [leadId, e] of primero) {
    const ms = Math.max(0, Date.parse(e.created_at) - (llegada.get(leadId) as number));
    todos.push(ms);
    if (e.user_id) {
      if (!tiemposDe.has(e.user_id)) tiemposDe.set(e.user_id, []);
      tiemposDe.get(e.user_id)!.push(ms);
    }
  }
  const medidas = new Map<string, Medida>(
    [...tiemposDe].map(([userId, t]) => [userId, { respondidas: t.length, medianaMs: mediana(t), enElDia: t.filter((x) => x <= DIA_MS).length }]),
  );
  return { filas: filasDeRespuesta(medidas, pendientes), respondidas: todos.length, medianaMs: mediana(todos) };
}

/**
 * Una fila por persona: lo medido de cada una (`medidas`, sea calculado acá o en la
 * base) más sus sin responder de hoy; "sin asignar" (null) solo con sus pendientes.
 */
export function filasDeRespuesta(medidas: Map<string, Medida>, pendientes: Pendiente[]): FilaRespuesta[] {
  const por = new Map<string | null, Medida & { sinResponder: number }>();
  for (const [userId, m] of medidas) por.set(userId, { ...m, sinResponder: 0 });
  for (const p of pendientes) {
    const fila = por.get(p.assigned_to) ?? { respondidas: 0, medianaMs: null, enElDia: 0, sinResponder: 0 };
    fila.sinResponder += p.n ?? 1;
    por.set(p.assigned_to, fila);
  }
  const filas: FilaRespuesta[] = [...por].map(([userId, f]) => ({ userId, ...f }));
  // Las personas primero (más respondidas arriba); "sin asignar" al final.
  filas.sort((a, b) => (a.userId === null ? 1 : b.userId === null ? -1 : b.respondidas - a.respondidas || b.sinResponder - a.sinResponder));
  return filas;
}

/** "12 min", "3 h", "1,5 días": para leer de un vistazo, no al minuto. */
export function fmtDuracion(ms: number): string {
  const min = ms / 60_000;
  if (min < 1) return 'menos de 1 min';
  if (min < 60) return `${Math.round(min)} min`;
  const h = min / 60;
  if (h < 24) return `${Math.round(h)} h`;
  const d = h / 24;
  const redondo = d < 10 ? Math.round(d * 2) / 2 : Math.round(d);
  return `${redondo.toLocaleString('es-AR')} ${redondo === 1 ? 'día' : 'días'}`;
}

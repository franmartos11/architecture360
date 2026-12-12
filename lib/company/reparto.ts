import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

// Reparto automático de consultas (por turno): lo configura un administrador en
// Equipo y lo aplica la base, en el trigger asignar_consulta_por_turno de
// schema.sql (ahí está la regla). Acá solo se lee y se guarda la configuración.

export interface Reparto {
  activo: boolean;
  /** Administradores y gestores que reciben consultas. */
  reciben: string[];
  /** A quién le toca la próxima (la misma regla que el trigger); null si nadie recibe. */
  siguiente: string | null;
}

export interface MiembroTurno { user_id: string; recibe_consultas: boolean; ultima_consulta_at: string | null; created_at: string }

/** El orden del trigger: quien hace más que no recibe (nunca primero), después el más antiguo en la empresa. */
export function siguienteEnTurno(miembros: MiembroTurno[]): string | null {
  const candidatos = miembros.filter((m) => m.recibe_consultas);
  candidatos.sort((a, b) => {
    if (a.ultima_consulta_at !== b.ultima_consulta_at) {
      if (a.ultima_consulta_at === null) return -1;
      if (b.ultima_consulta_at === null) return 1;
      return a.ultima_consulta_at < b.ultima_consulta_at ? -1 : 1;
    }
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
    return a.user_id < b.user_id ? -1 : 1;
  });
  return candidatos[0]?.user_id ?? null;
}

// La columna todavía no existe (falta correr schema.sql): el reparto no está disponible.
export const faltaColumna = (e: unknown) => {
  const code = (e as { code?: string } | null)?.code;
  return code === '42703' || code === 'PGRST204';
};

/**
 * La configuración de la empresa; null si la base todavía no tiene las columnas.
 * `ventas`: los administradores y gestores ya leídos (con las columnas del turno),
 * para no volver a pedirlos (la ficha de Equipo los lee junto con los miembros).
 */
export async function loadReparto(companyId: string, ventas?: MiembroTurno[]): Promise<Reparto | null> {
  const admin = createAdminClient();
  const [company, members] = await Promise.all([
    admin.from('companies').select('reparto_activo').eq('id', companyId).maybeSingle(),
    ventas
      ? Promise.resolve({ data: ventas, error: null })
      : admin.from('company_members').select('user_id, recibe_consultas, ultima_consulta_at, created_at')
        .eq('company_id', companyId).in('role', ['administrador', 'gestor']),
  ]);
  for (const r of [company, members]) {
    if (r.error) {
      if (faltaColumna(r.error)) return null;
      throw r.error;
    }
  }
  const filas = (members.data ?? []) as MiembroTurno[];
  return {
    activo: !!(company.data as { reparto_activo?: boolean } | null)?.reparto_activo,
    reciben: filas.filter((m) => m.recibe_consultas).map((m) => m.user_id),
    siguiente: siguienteEnTurno(filas),
  };
}

export class RepartoError extends Error {
  constructor(readonly motivo: string, readonly status: number) {
    super(motivo);
  }
}

/**
 * Prende o apaga el reparto y/o define quiénes reciben (administradores y
 * gestores de la empresa; los demás quedan sin recibir). Devuelve cómo quedó.
 */
export async function saveReparto(companyId: string, cambios: { activo?: boolean; reciben?: string[] }): Promise<Reparto> {
  const admin = createAdminClient();
  if (cambios.reciben) {
    const { data, error } = await admin.from('company_members').select('user_id').eq('company_id', companyId).in('role', ['administrador', 'gestor']);
    if (error) throw faltaColumna(error) ? new RepartoError('Falta actualizar la base para usar el reparto.', 409) : error;
    const ventas = new Set((data ?? []).map((m) => m.user_id as string));
    const pedidos = [...new Set(cambios.reciben)];
    if (pedidos.some((id) => !ventas.has(id))) throw new RepartoError('Solo pueden recibir consultas los administradores y gestores de la empresa.', 400);
    const no = [...ventas].filter((id) => !pedidos.includes(id));
    const escrituras = [
      ...(pedidos.length ? [admin.from('company_members').update({ recibe_consultas: true }).eq('company_id', companyId).in('user_id', pedidos)] : []),
      ...(no.length ? [admin.from('company_members').update({ recibe_consultas: false }).eq('company_id', companyId).in('user_id', no)] : []),
    ];
    for (const { error: e } of await Promise.all(escrituras)) {
      if (e) throw faltaColumna(e) ? new RepartoError('Falta actualizar la base para usar el reparto.', 409) : e;
    }
  }
  if (cambios.activo !== undefined) {
    const { error } = await admin.from('companies').update({ reparto_activo: cambios.activo }).eq('id', companyId);
    if (error) throw faltaColumna(error) ? new RepartoError('Falta actualizar la base para usar el reparto.', 409) : error;
  }
  const reparto = await loadReparto(companyId);
  if (!reparto) throw new RepartoError('Falta actualizar la base para usar el reparto.', 409);
  return reparto;
}

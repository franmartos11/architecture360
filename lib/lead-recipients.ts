import type { SupabaseClient } from '@supabase/supabase-js';
import { hasRole, type MemberRole } from '@/lib/project-roles';
import { normalizarEmailAvisos } from '@/lib/contacto';

// Quiénes reciben el aviso de un lead nuevo: el dueño y el equipo comercial
// (gestores y administradores ya aceptados). Los editores no gestionan
// leads y los pendientes todavía no son parte del proyecto, así que no
// reciben nada. El Set evita duplicados y conserva el orden: dueño primero.
export function leadRecipientIds(
  ownerId: string,
  members: { user_id: string; role: MemberRole; status: string }[]
): string[] {
  const ids = new Set<string>([ownerId]);
  for (const m of members) {
    if (m.status === 'accepted' && hasRole(m.role, 'gestor')) ids.add(m.user_id);
  }
  return [...ids];
}

/**
 * Correo extra al que le llegan las consultas de un proyecto (projects.consultas_email),
 * además del equipo: alguien que atiende las consultas sin cuenta en el panel.
 * Con el interruptor apagado (consultas_email_activo = false) no hay correo extra.
 * Consulta aparte y sin tirar nunca: si la columna todavía no existe (42703) o la
 * lectura falla, el aviso al equipo sale igual.
 */
export async function consultasEmailDe(sb: SupabaseClient, projectId: string): Promise<string | null> {
  try {
    const { data, error } = await sb.from('projects').select('consultas_email, consultas_email_activo').eq('id', projectId).maybeSingle();
    if (error) {
      if ((error as { code?: string }).code !== '42703') console.error('[leads] no se pudo leer el correo de avisos del proyecto', error);
      return null;
    }
    const row = data as { consultas_email?: string | null; consultas_email_activo?: boolean | null } | null;
    if (row?.consultas_email_activo === false) return null;
    return normalizarEmailAvisos(row?.consultas_email);
  } catch (err) {
    console.error('[leads] no se pudo leer el correo de avisos del proyecto', err);
    return null;
  }
}

/** El correo extra solo si no está ya entre los del equipo (sin distinguir mayúsculas). */
export function extraSiFalta(extra: string | null, enviados: string[]): string | null {
  if (!extra) return null;
  return enviados.some(e => e.toLowerCase() === extra) ? null : extra;
}

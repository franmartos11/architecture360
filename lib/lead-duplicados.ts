import type { SupabaseClient } from '@supabase/supabase-js';
import { phoneTail } from '@/lib/lead-columns';
import { normalizarTelefono } from '@/lib/whatsapp-bot/reglas';

// Consultas de la misma persona: mismo teléfono (normalizado, como lo compara
// el bot: "+54 9 351…", "0351 15…" y "351…" son el mismo) o mismo mail (sin
// mayúsculas). Solo se marcan, no se juntan: cada consulta sigue con su etapa,
// su responsable y su historial, y quien atiende decide qué hacer.
//
// En la base se buscan candidatos por las columnas indexadas (phone_tail, los
// últimos 6 dígitos; email tal cual y en minúsculas) y la comparación fina se
// hace acá. Un mail cargado con otras mayúsculas en las dos consultas
// ("Ana@X.com" y "ANA@x.com") no se encuentra: es raro y no vale una columna más.

export interface Contacto {
  id: string;
  phone: string | null;
  email: string | null;
}

/** El teléfono como clave de comparación; null si no alcanza para identificar a alguien. */
export function claveTelefono(phone: string | null | undefined): string | null {
  const normalizado = normalizarTelefono(phone);
  if (normalizado) return normalizado;
  const digitos = String(phone ?? '').replace(/\D/g, '');
  return digitos.length >= 8 ? digitos : null;
}

export function claveEmail(email: string | null | undefined): string | null {
  const e = String(email ?? '').trim().toLowerCase();
  return e.includes('@') ? e : null;
}

export function mismoContacto(a: Contacto, b: Contacto): boolean {
  const ta = claveTelefono(a.phone);
  if (ta && ta === claveTelefono(b.phone)) return true;
  const ea = claveEmail(a.email);
  return !!ea && ea === claveEmail(b.email);
}

const porFechaDesc = (a: { created_at: string }, b: { created_at: string }) => b.created_at.localeCompare(a.created_at);

/**
 * Para cada consulta de `leads`, las otras de la misma persona dentro de
 * `projectIds` (descartadas incluidas), de la más nueva a la más vieja. Solo
 * están en el mapa las que tienen alguna. `columns` tiene que traer id, phone,
 * email y created_at. Dos pedidos a la base como mucho, para todas juntas.
 */
export async function buscarRelacionadas<T extends Contacto & { created_at: string }>(
  sb: SupabaseClient, projectIds: string[], leads: Contacto[], columns: string,
): Promise<Map<string, T[]>> {
  const tails = [...new Set(leads.map((l) => phoneTail(l.phone)).filter((t): t is string => !!t))];
  const emails = [...new Set(leads.flatMap((l) => {
    const e = l.email?.trim();
    return e ? [e, e.toLowerCase()] : [];
  }))];
  const out = new Map<string, T[]>();
  if (projectIds.length === 0 || (tails.length === 0 && emails.length === 0)) return out;

  const pedidos = [
    ...(tails.length ? [sb.from('leads').select(columns).in('project_id', projectIds).in('phone_tail', tails).limit(1000)] : []),
    ...(emails.length ? [sb.from('leads').select(columns).in('project_id', projectIds).in('email', emails).limit(1000)] : []),
  ];
  const resultados = await Promise.all(pedidos);
  const candidatos = new Map<string, T>();
  for (const { data, error } of resultados) {
    if (error) throw error;
    for (const row of (data ?? []) as unknown as T[]) candidatos.set(row.id, row);
  }

  for (const lead of leads) {
    const otras = [...candidatos.values()].filter((c) => c.id !== lead.id && mismoContacto(lead, c)).sort(porFechaDesc);
    if (otras.length > 0) out.set(lead.id, otras);
  }
  return out;
}

/** Cuántas otras consultas tiene la misma persona, por id (solo las que tienen alguna). */
export async function contarRepetidas(sb: SupabaseClient, projectIds: string[], leads: Contacto[]): Promise<Record<string, number>> {
  const mapa = await buscarRelacionadas(sb, projectIds, leads, 'id, phone, email, created_at');
  return Object.fromEntries([...mapa].map(([id, otras]) => [id, otras.length]));
}

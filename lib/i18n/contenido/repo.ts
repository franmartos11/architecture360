import 'server-only';
// Lectura y escritura de content_translations y del candado de corridas
// (content_translation_runs). El trabajo escribe con service-role; el panel
// lee con la sesión (RLS: editor en adelante).
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Locale } from '@/lib/i18n/locales';

/** Cuánto dura el candado de una corrida (si el proceso muere, vence solo). */
export const CANDADO_MS = 5 * 60_000;
/** Tras una corrida con fallas, las visitas no disparan otra por este tiempo. */
export const ESPERA_TRAS_FALLA_MS = 15 * 60_000;
/** PostgREST corta a 1000 filas por pedido. */
export const PAGINA = 1000;

export type FilaTraduccion = {
  clave: string;
  fuente: string;
  fuente_hash: string;
  texto: string;
  editada: boolean;
  revisar: boolean;
};

const iso = (d: Date, masMs = 0) => new Date(d.getTime() + masMs).toISOString();

/**
 * Toma el candado del proyecto. Dos pasos, cada uno atómico: crear la fila
 * (si no existía) o pasarle por encima a una vencida. En modo 'auto' (una
 * visita) además respeta la espera tras una corrida que falló.
 */
export async function tomarCandado(sb: SupabaseClient, projectId: string, modo: 'auto' | 'panel', ahora = new Date()): Promise<boolean> {
  const hasta = iso(ahora, CANDADO_MS);
  // La espera queda puesta desde que arranca: si la función muere sin soltar
  // (timeout), las visitas no la relanzan apenas vence el candado.
  // soltarCandado la limpia cuando la corrida termina bien.
  const espera = iso(ahora, ESPERA_TRAS_FALLA_MS);
  const nueva = await sb
    .from('content_translation_runs')
    .upsert({ project_id: projectId, running_until: hasta, retry_after: espera, updated_at: iso(ahora) }, { onConflict: 'project_id', ignoreDuplicates: true })
    .select('project_id');
  if (nueva.error) {
    console.error('[traduccion] no se pudo tomar el candado:', nueva.error.message);
    return false;
  }
  if (nueva.data?.length) return true;

  let q = sb
    .from('content_translation_runs')
    .update({ running_until: hasta, retry_after: espera, updated_at: iso(ahora) })
    .eq('project_id', projectId)
    .lt('running_until', iso(ahora));
  if (modo === 'auto') q = q.lt('retry_after', iso(ahora));
  const vencida = await q.select('project_id');
  if (vencida.error) {
    console.error('[traduccion] no se pudo tomar el candado:', vencida.error.message);
    return false;
  }
  return !!vencida.data?.length;
}

export async function soltarCandado(sb: SupabaseClient, projectId: string, r: { fallo: string | null }, ahora = new Date()): Promise<void> {
  const { error } = await sb
    .from('content_translation_runs')
    .update({
      running_until: iso(ahora),
      retry_after: r.fallo ? iso(ahora, ESPERA_TRAS_FALLA_MS) : iso(ahora),
      last_error: r.fallo,
      updated_at: iso(ahora),
    })
    .eq('project_id', projectId);
  // Si no se pudo soltar, vence solo en CANDADO_MS.
  if (error) console.error('[traduccion] no se pudo soltar el candado:', error.message);
}

export async function leerFilas(sb: SupabaseClient, projectId: string, locale: Locale): Promise<FilaTraduccion[]> {
  const filas: FilaTraduccion[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await sb
      .from('content_translations')
      .select('clave, fuente, fuente_hash, texto, editada, revisar')
      .eq('project_id', projectId)
      .eq('locale', locale)
      .order('clave')
      .range(desde, desde + PAGINA - 1);
    if (error) throw new Error(`leerFilas: ${error.message}`);
    filas.push(...((data ?? []) as FilaTraduccion[]));
    if ((data ?? []).length < PAGINA) return filas;
  }
}

export async function guardarFilas(sb: SupabaseClient, projectId: string, locale: Locale, filas: FilaTraduccion[]): Promise<void> {
  const ahora = new Date().toISOString();
  for (let i = 0; i < filas.length; i += 500) {
    const { error } = await sb
      .from('content_translations')
      .upsert(filas.slice(i, i + 500).map(f => ({ ...f, project_id: projectId, locale, updated_at: ahora })), { onConflict: 'project_id,locale,clave' });
    if (error) throw new Error(`guardarFilas: ${error.message}`);
  }
}

export async function borrarClaves(sb: SupabaseClient, projectId: string, locale: Locale, claves: string[]): Promise<void> {
  for (let i = 0; i < claves.length; i += 200) {
    const { error } = await sb
      .from('content_translations')
      .delete()
      .eq('project_id', projectId)
      .eq('locale', locale)
      .in('clave', claves.slice(i, i + 200));
    if (error) throw new Error(`borrarClaves: ${error.message}`);
  }
}

import type { SupabaseClient } from '@supabase/supabase-js';

/** Link de WhatsApp al número de Atrium con el mensaje del código ya escrito. */
export function trialWaLink(numero: string, code: string): string {
  return `https://wa.me/${numero}?text=` + encodeURIComponent('Mi código de Atrium es ' + code);
}

/** Número del bot que verifica las pruebas (wa_bots.verifica_pruebas), o null si no hay. Service role. */
export async function getVerifierNumber(admin: SupabaseClient): Promise<string | null> {
  const { data } = await admin.from('wa_bots').select('numero').eq('verifica_pruebas', true).maybeSingle();
  const numero = (data as { numero?: string | null } | null)?.numero;
  return numero ? numero : null;
}

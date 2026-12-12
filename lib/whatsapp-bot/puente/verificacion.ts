// Verificación de la prueba de 30 días (bot de Atrium con verifica_pruebas):
// la persona manda "Mi código de Atrium es 482193" y el puente llama a
// start_trial_from_whatsapp. Responde siempre dentro de la conversación que
// la persona abrió; nunca manda un primer mensaje.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { WaBot } from '@/types/whatsapp-bot';
import type * as Repo from '../repo';
import { destinoWhatsapp, normalizarTelefono } from '../reglas';
import type { MensajeEntrante } from './mensaje';

export type ResultadoPrueba = {
  result: 'started' | 'numero_usado' | 'ya_tiene_empresa' | 'demasiados_intentos' | 'sin_codigo';
  company_id?: string;
  company_name?: string;
  contact_name?: string;
};

/** Código de 6 dígitos de "Mi código de Atrium es 482193" (sin mayúsculas ni acentos), o null. */
export function extraerCodigoPrueba(cuerpo: string): string | null {
  const t = cuerpo
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ');
  return /codigo de atrium\D{0,10}(\d{6})/.exec(t)?.[1] ?? null;
}

export function respuestaVerificacion(r: ResultadoPrueba): string | null {
  switch (r.result) {
    case 'started':
      return `¡Listo, ${r.contact_name ?? ''}! Ya podés volver a Atrium y cargar tu proyecto. Si tenés dudas, escribime por acá.`.replace(
        '¡Listo, !',
        '¡Listo!',
      );
    case 'numero_usado':
      return 'Este número ya usó la prueba de Atrium. Te paso con ventas: en un rato te escribimos.';
    case 'ya_tiene_empresa':
      return 'Tu cuenta ya tiene una empresa en Atrium. Entrá al panel para seguir.';
    case 'demasiados_intentos':
      return 'Probaste varios códigos. Esperá una hora y pedí uno nuevo en Atrium.';
    default:
      return null;
  }
}

export type DepsVerificador = {
  sb: SupabaseClient;
  repo: Pick<typeof Repo, 'encolar' | 'emailNuevoLead'>;
  bot: WaBot;
  log?: (m: string) => void;
};

export function crearVerificadorPrueba(deps: DepsVerificador) {
  const { sb, repo, bot } = deps;
  const log = deps.log ?? ((t: string) => console.error(t));

  return async function verificarPrueba(m: MensajeEntrante, convId: string): Promise<'atendido' | 'seguir'> {
    const codigo = extraerCodigoPrueba(m.cuerpo);
    if (!codigo) return 'seguir';
    let r: ResultadoPrueba | null;
    try {
      const { data, error } = await sb.rpc('start_trial_from_whatsapp', {
        p_code: codigo,
        p_numero: normalizarTelefono(m.numero ?? ''),
        p_wid: m.wid,
        p_lead_project_id: bot.project_id,
      });
      if (error) throw new Error(error.message);
      r = data as ResultadoPrueba | null;
    } catch (e) {
      log(`[verificacion] no pude verificar un código: ${e instanceof Error ? e.message : String(e)}`);
      return 'seguir';
    }
    const texto = r ? respuestaVerificacion(r) : null;
    if (!r || !texto) return 'seguir';

    // La RPC ya resolvió el código: aunque no se pueda encolar la respuesta,
    // el mensaje queda atendido (la IA no tiene que contestar un código).
    try {
      await repo.encolar(sb, {
        bot_id: bot.id,
        conversacion_id: convId,
        destino: destinoWhatsapp({ contacto_wid: m.wid, contacto_numero: m.numero }),
        cuerpo: texto,
        adjunto_url: null,
        origen: 'bot',
        autor_id: null,
        orden_at: new Date(m.at.getTime() + 1).toISOString(),
        parte: 0,
      });
    } catch (e) {
      log(`[verificacion] no pude encolar la respuesta del código (${r.result}): ${e instanceof Error ? e.message : String(e)}`);
    }
    if (r.result === 'started') {
      void repo
        .emailNuevoLead(
          sb,
          bot.project_id,
          'Atrium',
          { nombre: r.contact_name ?? null, resumen: `Empezó la prueba: ${r.company_name ?? ''}` },
          m.numero ?? m.wid,
        )
        .catch((e) => log(`[verificacion] email de ventas: ${e instanceof Error ? e.message : String(e)}`));
    }
    return 'atendido';
  };
}

// Traduce textos de la desarrolladora con Claude, por tandas.
//
// Mismo modelo y cliente que el bot. La salida es JSON validado con zod: lo
// que la IA no devuelve (o devuelve vacío) queda sin traducir y se reintenta
// en la próxima corrida; un id que no se pidió se descarta.
// Sin imports de next/react.
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)
import Anthropic, { AnthropicError } from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { MODELO } from '@/lib/whatsapp-bot/ia/turno';
import { sumarUso, USO_VACIO, type UsoTurno } from '@/lib/whatsapp-bot/ia/uso';
import type { Locale } from '@/lib/i18n/locales';

export type ClienteTraductor = Pick<Anthropic, 'messages'>;

/** Tamaño de cada pedido a la IA y cuántos van a la vez. */
export const TANDA = { maxItems: 40, maxCaracteres: 6000, paralelo: 3 } as const;

const IDIOMA: Record<Exclude<Locale, 'es'>, string> = { en: 'English' };

const system = (idioma: string) => [
  `You translate real-estate project content from Spanish (Argentina) into ${idioma} for international home buyers.`,
  'Translate each item faithfully: do not add, remove, summarize or embellish information.',
  'Keep numbers, measurements, currencies, dates, proper names (project, building, street, brand and place names) and line breaks exactly as they are.',
  `Keep the tone of the original. If an item is already in ${idioma} or is only a name or code, return it unchanged.`,
  'Return exactly one translation for each input id.',
].join('\n');

const Salida = z.object({
  traducciones: z.array(z.object({ id: z.string(), texto: z.string() })),
});

/** Agrupa los textos en tandas de hasta TANDA.maxItems y TANDA.maxCaracteres (un texto más largo va solo). */
export function armarTandas(textos: string[]): string[][] {
  const tandas: string[][] = [];
  let actual: string[] = [];
  let caracteres = 0;
  for (const t of textos) {
    if (actual.length && (actual.length >= TANDA.maxItems || caracteres + t.length > TANDA.maxCaracteres)) {
      tandas.push(actual);
      actual = [];
      caracteres = 0;
    }
    actual.push(t);
    caracteres += t.length;
  }
  if (actual.length) tandas.push(actual);
  return tandas;
}

type Resultado = { traducciones: Map<string, string>; uso: UsoTurno; fallidos: number };
/** Se llama al terminar cada tanda: así lo ya traducido se guarda aunque la corrida se corte después. */
export type AlTerminarTanda = (parcial: Resultado) => Promise<void>;

async function traducirTanda(cliente: ClienteTraductor, tanda: string[], idioma: string): Promise<Resultado> {
  const items = tanda.map((texto, i) => ({ id: `t${i}`, texto }));
  let uso = USO_VACIO;
  for (let intento = 0; intento < 2; intento++) {
    try {
      const r = await cliente.messages.parse({
        model: MODELO,
        max_tokens: 16000,
        output_config: { effort: 'low', format: zodOutputFormat(Salida) },
        system: system(idioma),
        messages: [{ role: 'user', content: JSON.stringify(items) }],
      });
      uso = sumarUso(uso, r as unknown as Parameters<typeof sumarUso>[1]);
      const traducciones = new Map<string, string>();
      for (const t of r.parsed_output?.traducciones ?? []) {
        const original = items.find(i => i.id === t.id);
        if (original && t.texto.trim() && !traducciones.has(original.texto)) traducciones.set(original.texto, t.texto);
      }
      return { traducciones, uso, fallidos: tanda.length - traducciones.size };
    } catch (e) {
      // AnthropicError cubre los errores de la API y también una salida que
      // no se pudo leer (cortada por max_tokens, JSON roto): esa tanda falla
      // sola, las demás siguen. Un error de otro tipo es un bug y se propaga.
      if (!(e instanceof AnthropicError)) throw e;
      console.error(`[traduccion] error de Claude (intento ${intento + 1}):`, e.message);
    }
  }
  return { traducciones: new Map(), uso, fallidos: tanda.length };
}

/** Traduce `textos` (castellano) a `locale`. Devuelve castellano → traducción. */
export async function traducirTextos(
  cliente: ClienteTraductor,
  textos: string[],
  locale: Exclude<Locale, 'es'>,
  alTanda?: AlTerminarTanda,
): Promise<Resultado> {
  const tandas = armarTandas([...new Set(textos)]);
  const total: Resultado = { traducciones: new Map(), uso: USO_VACIO, fallidos: 0 };
  // Pool chico: hasta TANDA.paralelo tandas a la vez.
  let siguiente = 0;
  const trabajar = async () => {
    while (siguiente < tandas.length) {
      const r = await traducirTanda(cliente, tandas[siguiente++], IDIOMA[locale]);
      if (alTanda) await alTanda(r);
      r.traducciones.forEach((v, k) => total.traducciones.set(k, v));
      total.fallidos += r.fallidos;
      total.uso = {
        modelo: r.uso.modelo ?? total.uso.modelo,
        llamadas: total.uso.llamadas + r.uso.llamadas,
        inputTokens: total.uso.inputTokens + r.uso.inputTokens,
        outputTokens: total.uso.outputTokens + r.uso.outputTokens,
        cacheReadTokens: total.uso.cacheReadTokens + r.uso.cacheReadTokens,
        cacheWriteTokens: total.uso.cacheWriteTokens + r.uso.cacheWriteTokens,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(TANDA.paralelo, tandas.length) }, trabajar));
  return total;
}

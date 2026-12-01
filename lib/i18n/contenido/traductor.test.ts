import { describe, it, expect, vi } from 'vitest';
import Anthropic, { AnthropicError } from '@anthropic-ai/sdk';
import { armarTandas, traducirTextos, TANDA } from './traductor';

type Pedido = { model: string; output_config: { effort: string }; messages: { content: string }[]; system: string };

/** Cliente falso: traduce anteponiendo "EN " salvo que `responder` diga otra cosa. */
function clienteFalso(responder?: (items: { id: string; texto: string }[]) => { id: string; texto: string }[]) {
  const parse = vi.fn(async (pedido: Pedido) => {
    const items = JSON.parse(pedido.messages[0].content) as { id: string; texto: string }[];
    const traducciones = responder ? responder(items) : items.map(i => ({ id: i.id, texto: `EN ${i.texto}` }));
    return {
      model: 'claude-opus-5-5',
      usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      parsed_output: { traducciones },
    };
  });
  return { cliente: { messages: { parse } } as never, parse };
}

const errorApi = () => new Anthropic.APIError(529, { type: 'error', error: { type: 'overloaded_error' } }, 'overloaded', new Headers());

describe('armarTandas', () => {
  it('corta por cantidad y por caracteres', () => {
    const cortos = Array.from({ length: 85 }, (_, i) => `texto ${i}`);
    expect(armarTandas(cortos).map(t => t.length)).toEqual([TANDA.maxItems, TANDA.maxItems, 5]);
    expect(armarTandas(['a'.repeat(4000), 'b'.repeat(4000), 'c'.repeat(4000)]).map(t => t.length)).toEqual([1, 1, 1]);
    expect(armarTandas(['corto', 'x'.repeat(9000), 'otro']).map(t => t.length)).toEqual([1, 1, 1]);
  });
});

describe('traducirTextos', () => {
  it('traduce y devuelve el mapa castellano → inglés', async () => {
    const { cliente } = clienteFalso(items => items.map(i => ({ id: i.id, texto: i.texto === 'Pileta climatizada' ? 'Heated pool' : i.texto })));
    const r = await traducirTextos(cliente, ['Pileta climatizada'], 'en');
    expect(r.traducciones.get('Pileta climatizada')).toBe('Heated pool');
    expect(r.fallidos).toBe(0);
  });

  it('un texto repetido se manda una sola vez', async () => {
    const { cliente, parse } = clienteFalso();
    const r = await traducirTextos(cliente, ['Baño', 'Baño', 'Cocina'], 'en');
    expect(JSON.parse(parse.mock.calls[0][0].messages[0].content)).toHaveLength(2);
    expect(r.traducciones.get('Baño')).toBe('EN Baño');
  });

  it('descarta ids que no se pidieron y cuenta los que faltan', async () => {
    const { cliente } = clienteFalso(() => [{ id: 't0', texto: 'One' }, { id: 't9', texto: 'Invented' }]);
    const r = await traducirTextos(cliente, ['Uno', 'Dos'], 'en');
    expect([...r.traducciones.entries()]).toEqual([['Uno', 'One']]);
    expect(r.fallidos).toBe(1);
  });

  it('una traducción vacía cuenta como fallida', async () => {
    const { cliente } = clienteFalso(items => items.map(i => ({ id: i.id, texto: '  ' })));
    const r = await traducirTextos(cliente, ['Uno'], 'en');
    expect(r.traducciones.size).toBe(0);
    expect(r.fallidos).toBe(1);
  });

  it('sin parsed_output la tanda entera falla', async () => {
    const parse = vi.fn().mockResolvedValue({ model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: 1 }, parsed_output: null });
    const r = await traducirTextos({ messages: { parse } } as never, ['Uno', 'Dos'], 'en');
    expect(r.fallidos).toBe(2);
  });

  it('reintenta una vez un error de la API y después da la tanda por fallida', async () => {
    const parse = vi.fn().mockRejectedValue(errorApi());
    const r = await traducirTextos({ messages: { parse } } as never, ['Uno', 'Dos'], 'en');
    expect(parse).toHaveBeenCalledTimes(2);
    expect(r.fallidos).toBe(2);
    expect(r.traducciones.size).toBe(0);
  });

  it('un error de la API seguido de un éxito traduce igual', async () => {
    const { parse: ok } = clienteFalso();
    const parse = vi.fn().mockRejectedValueOnce(errorApi()).mockImplementation(ok);
    const r = await traducirTextos({ messages: { parse } } as never, ['Uno'], 'en');
    expect(r.traducciones.get('Uno')).toBe('EN Uno');
  });

  it('una respuesta que no se puede leer (cortada o JSON roto) solo hace fallar su tanda', async () => {
    const { parse: ok } = clienteFalso();
    const parse = vi.fn(async (pedido: Pedido) => {
      // La primera tanda viene rota siempre; la otra, bien.
      if (JSON.parse(pedido.messages[0].content)[0].texto === 'texto 0') throw new AnthropicError('Failed to parse structured output');
      return ok(pedido);
    });
    const textos = Array.from({ length: 50 }, (_, i) => `texto ${i}`);
    const r = await traducirTextos({ messages: { parse } } as never, textos, 'en');
    expect(r.fallidos).toBe(40);
    expect(r.traducciones.get('texto 45')).toBe('EN texto 45');
  });

  it('avisa cada tanda terminada, con sus traducciones y su uso', async () => {
    const { cliente } = clienteFalso();
    const alTanda = vi.fn().mockResolvedValue(undefined);
    await traducirTextos(cliente, Array.from({ length: 50 }, (_, i) => `texto ${i}`), 'en', alTanda);
    expect(alTanda).toHaveBeenCalledTimes(2);
    const [primera] = alTanda.mock.calls[0];
    expect(primera.traducciones.size).toBe(40);
    expect(primera.uso.llamadas).toBe(1);
  });

  it('un error que no es de la API se propaga', async () => {
    const parse = vi.fn().mockRejectedValue(new TypeError('bug'));
    await expect(traducirTextos({ messages: { parse } } as never, ['Uno'], 'en')).rejects.toThrow('bug');
  });

  it('suma el uso de todas las llamadas', async () => {
    const { cliente } = clienteFalso();
    const r = await traducirTextos(cliente, Array.from({ length: 50 }, (_, i) => `texto ${i}`), 'en');
    expect(r.uso.llamadas).toBe(2);
    expect(r.uso.inputTokens).toBe(200);
    expect(r.uso.outputTokens).toBe(100);
    expect(r.uso.modelo).toBe('claude-opus-5-5');
  });

  it('pide el modelo del bot con effort low y las instrucciones de traducción', async () => {
    const { cliente, parse } = clienteFalso();
    await traducirTextos(cliente, ['Uno'], 'en');
    const pedido = parse.mock.calls[0][0];
    expect(pedido.model).toBe('claude-opus-5-5');
    expect(pedido.output_config.effort).toBe('low');
    expect(pedido.system).toMatch(/do not add, remove, summarize or embellish/);
  });

  it('sin textos no llama a la IA', async () => {
    const { cliente, parse } = clienteFalso();
    const r = await traducirTextos(cliente, [], 'en');
    expect(parse).not.toHaveBeenCalled();
    expect(r.uso.llamadas).toBe(0);
  });
});

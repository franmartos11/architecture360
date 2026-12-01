import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { tomarCandado, soltarCandado, leerFilas, guardarFilas, borrarClaves, CANDADO_MS, ESPERA_TRAS_FALLA_MS, PAGINA } from './repo';

const ahora = new Date('2026-11-30T12:00:00Z');
const iso = (ms: number) => new Date(ahora.getTime() + ms).toISOString();
const consulta = (sb: ReturnType<typeof mockSupabase>, i: number) => sb.from.mock.results[i].value;

describe('tomarCandado', () => {
  it('fila nueva: lo toma', async () => {
    const sb = mockSupabase({ results: [{ data: [{ project_id: 'p1' }] }] });
    expect(await tomarCandado(sb as never, 'p1', 'auto', ahora)).toBe(true);
    expect(sb.from).toHaveBeenCalledTimes(1);
    expect(sb.from).toHaveBeenCalledWith('content_translation_runs');
    const q = consulta(sb, 0);
    expect(q.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ project_id: 'p1', running_until: iso(CANDADO_MS) }),
      { onConflict: 'project_id', ignoreDuplicates: true },
    );
  });

  it('fila existente vencida: lo toma', async () => {
    const sb = mockSupabase({ results: [{ data: [] }, { data: [{ project_id: 'p1' }] }] });
    expect(await tomarCandado(sb as never, 'p1', 'panel', ahora)).toBe(true);
    expect(consulta(sb, 1).update).toHaveBeenCalledWith(expect.objectContaining({ running_until: iso(CANDADO_MS) }));
  });

  it('en uso: no lo toma', async () => {
    const sb = mockSupabase({ results: [{ data: [] }, { data: [] }] });
    expect(await tomarCandado(sb as never, 'p1', 'auto', ahora)).toBe(false);
  });

  it('en modo auto respeta la espera tras una falla; en modo panel no', async () => {
    const auto = mockSupabase({ results: [{ data: [] }, { data: [] }] });
    await tomarCandado(auto as never, 'p1', 'auto', ahora);
    expect(consulta(auto, 1).lt.mock.calls).toEqual([['running_until', ahora.toISOString()], ['retry_after', ahora.toISOString()]]);

    const panel = mockSupabase({ results: [{ data: [] }, { data: [] }] });
    await tomarCandado(panel as never, 'p1', 'panel', ahora);
    expect(consulta(panel, 1).lt.mock.calls).toEqual([['running_until', ahora.toISOString()]]);
  });

  it('al tomarlo ya deja la espera puesta: una corrida que muere sin soltar no se repite en cada visita', async () => {
    const nueva = mockSupabase({ results: [{ data: [{ project_id: 'p1' }] }] });
    await tomarCandado(nueva as never, 'p1', 'auto', ahora);
    expect(consulta(nueva, 0).upsert.mock.calls[0][0]).toEqual(expect.objectContaining({ retry_after: iso(ESPERA_TRAS_FALLA_MS) }));
    const vencida = mockSupabase({ results: [{ data: [] }, { data: [{ project_id: 'p1' }] }] });
    await tomarCandado(vencida as never, 'p1', 'auto', ahora);
    expect(consulta(vencida, 1).update.mock.calls[0][0]).toEqual(expect.objectContaining({ retry_after: iso(ESPERA_TRAS_FALLA_MS) }));
  });

  it('un error de la base: no lo toma', async () => {
    const sb = mockSupabase({ results: [{ error: { message: 'x' } }] });
    expect(await tomarCandado(sb as never, 'p1', 'auto', ahora)).toBe(false);
  });
});

describe('soltarCandado', () => {
  it('con falla deja retry_after 15 minutos después', async () => {
    const sb = mockSupabase({ results: [{ error: null }] });
    await soltarCandado(sb as never, 'p1', { fallo: '2 textos sin traducir' }, ahora);
    expect(consulta(sb, 0).update).toHaveBeenCalledWith(expect.objectContaining({
      running_until: ahora.toISOString(), retry_after: iso(ESPERA_TRAS_FALLA_MS), last_error: '2 textos sin traducir',
    }));
    expect(consulta(sb, 0).eq).toHaveBeenCalledWith('project_id', 'p1');
  });

  it('sin falla, puede volver a correr ya', async () => {
    const sb = mockSupabase({ results: [{ error: null }] });
    await soltarCandado(sb as never, 'p1', { fallo: null }, ahora);
    expect(consulta(sb, 0).update).toHaveBeenCalledWith(expect.objectContaining({ retry_after: ahora.toISOString(), last_error: null }));
  });
});

describe('filas', () => {
  it('leerFilas pagina de a PAGINA filas', async () => {
    const llena = Array.from({ length: PAGINA }, (_, i) => ({ clave: `k${i}` }));
    const sb = mockSupabase({ results: [{ data: llena }, { data: [{ clave: 'ultima' }] }] });
    const filas = await leerFilas(sb as never, 'p1', 'en');
    expect(filas).toHaveLength(PAGINA + 1);
    expect(consulta(sb, 1).range).toHaveBeenCalledWith(PAGINA, 2 * PAGINA - 1);
  });

  it('leerFilas tira si la base falla', async () => {
    const sb = mockSupabase({ results: [{ error: { message: 'caída' } }] });
    await expect(leerFilas(sb as never, 'p1', 'en')).rejects.toThrow(/caída/);
  });

  it('guardarFilas hace upsert por (project_id, locale, clave)', async () => {
    const sb = mockSupabase({ results: [{ error: null }] });
    await guardarFilas(sb as never, 'p1', 'en', [{ clave: 'k', fuente: 'a', fuente_hash: 'h', texto: 'b', editada: false, revisar: false }]);
    const [filas, opciones] = consulta(sb, 0).upsert.mock.calls[0];
    expect(filas[0]).toEqual(expect.objectContaining({ project_id: 'p1', locale: 'en', clave: 'k', texto: 'b' }));
    expect(opciones).toEqual({ onConflict: 'project_id,locale,clave' });
  });

  it('borrarClaves sin claves no consulta', async () => {
    const sb = mockSupabase({ results: [] });
    await borrarClaves(sb as never, 'p1', 'en', []);
    expect(sb.from).not.toHaveBeenCalled();
  });
});

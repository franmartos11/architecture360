import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { crearVerificadorPrueba, extraerCodigoPrueba, respuestaVerificacion } from './verificacion';
import { botPrueba, convPrueba, entrantePrueba } from './prueba-fixtures';

describe('extraerCodigoPrueba', () => {
  it('encuentra el código', () => {
    expect(extraerCodigoPrueba('Mi código de Atrium es 482193')).toBe('482193');
    expect(extraerCodigoPrueba('MI CODIGO DE ATRIUM ES  482193 gracias')).toBe('482193');
  });
  it('no confunde otros números ni códigos cortos', () => {
    expect(extraerCodigoPrueba('Hola, ¿la entrega es en 2027? Tengo 482193 ahorrados')).toBeNull();
    expect(extraerCodigoPrueba('código de Atrium es 4821')).toBeNull();
  });
});

describe('respuestaVerificacion', () => {
  it('textos por resultado', () => {
    expect(respuestaVerificacion({ result: 'started', contact_name: 'Ana' })).toBe(
      '¡Listo, Ana! Ya podés volver a Atrium y cargar tu proyecto. Si tenés dudas, escribime por acá.',
    );
    expect(respuestaVerificacion({ result: 'numero_usado' })).toContain('ya usó la prueba');
    expect(respuestaVerificacion({ result: 'ya_tiene_empresa' })).toContain('ya tiene una empresa');
    expect(respuestaVerificacion({ result: 'demasiados_intentos' })).toContain('Esperá una hora');
    expect(respuestaVerificacion({ result: 'sin_codigo' })).toBeNull();
  });
});

function armar(resultado: unknown, rpcError: unknown = null) {
  const sb = { rpc: vi.fn(async () => ({ data: resultado, error: rpcError })) } as unknown as SupabaseClient;
  const repo = { encolar: vi.fn(async () => ({})), emailNuevoLead: vi.fn(async () => {}) };
  const log = vi.fn();
  const verificar = crearVerificadorPrueba({ sb, repo: repo as never, bot: botPrueba(), log });
  return { sb, repo, log, verificar };
}

describe('crearVerificadorPrueba', () => {
  it('started: llama a la RPC, responde en la conversación y avisa a ventas', async () => {
    const { sb, repo, verificar } = armar({ result: 'started', company_name: 'Acme', contact_name: 'Ana' });
    const r = await verificar(entrantePrueba({ cuerpo: 'Mi código de Atrium es 482193' }), 'c1');
    expect(r).toBe('atendido');
    expect(sb.rpc).toHaveBeenCalledWith('start_trial_from_whatsapp', {
      p_code: '482193',
      p_numero: '5491155551234',
      p_wid: '5491155551234@c.us',
      p_lead_project_id: 'proj1',
    });
    expect(repo.encolar).toHaveBeenCalledTimes(1);
    expect(repo.encolar).toHaveBeenCalledWith(
      sb,
      expect.objectContaining({ bot_id: 'bot1', conversacion_id: 'c1', origen: 'bot', cuerpo: expect.stringContaining('Ana') }),
    );
    expect(repo.emailNuevoLead).toHaveBeenCalledTimes(1);
    expect((repo.emailNuevoLead.mock.calls[0] as unknown[])[3]).toMatchObject({ resumen: 'Empezó la prueba: Acme' });
  });

  it('numero null: pasa null y el wid', async () => {
    const { sb, verificar } = armar({ result: 'numero_usado' });
    await verificar(entrantePrueba({ cuerpo: 'código de atrium 482193', numero: null, wid: 'x@lid' }), 'c1');
    expect(sb.rpc).toHaveBeenCalledWith(
      'start_trial_from_whatsapp',
      expect.objectContaining({ p_numero: null, p_wid: 'x@lid' }),
    );
  });

  it('numero_usado: responde sin email', async () => {
    const { repo, verificar } = armar({ result: 'numero_usado' });
    expect(await verificar(entrantePrueba({ cuerpo: 'código de atrium 482193' }), 'c1')).toBe('atendido');
    expect(repo.encolar).toHaveBeenCalledTimes(1);
    expect(repo.emailNuevoLead).not.toHaveBeenCalled();
  });

  it('sin_codigo: el mensaje sigue al bot, sin responder', async () => {
    const { repo, verificar } = armar({ result: 'sin_codigo' });
    expect(await verificar(entrantePrueba({ cuerpo: 'código de atrium 482193' }), 'c1')).toBe('seguir');
    expect(repo.encolar).not.toHaveBeenCalled();
  });

  it('started y encolar falla: queda atendido (la IA no contesta el código), lo anota y avisa a ventas igual', async () => {
    const { repo, log, verificar } = armar({ result: 'started', company_name: 'Acme', contact_name: 'Ana' });
    repo.encolar.mockRejectedValueOnce(new Error('cola caída'));
    const r = await verificar(entrantePrueba({ cuerpo: 'Mi código de Atrium es 482193' }), 'c1');
    expect(r).toBe('atendido');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('cola caída'));
    expect(repo.emailNuevoLead).toHaveBeenCalledTimes(1);
  });

  it('numero_usado y encolar falla: igual queda atendido', async () => {
    const { repo, log, verificar } = armar({ result: 'numero_usado' });
    repo.encolar.mockRejectedValueOnce(new Error('cola caída'));
    expect(await verificar(entrantePrueba({ cuerpo: 'Mi código de Atrium es 482193' }), 'c1')).toBe('atendido');
    expect(log).toHaveBeenCalled();
  });

  it('error de la RPC: sigue al bot y lo anota', async () => {
    const { repo, log, verificar } = armar(null, { message: 'boom' });
    expect(await verificar(entrantePrueba({ cuerpo: 'código de atrium 482193' }), 'c1')).toBe('seguir');
    expect(repo.encolar).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalled();
  });
});
void convPrueba;

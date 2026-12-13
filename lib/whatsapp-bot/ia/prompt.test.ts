import { describe, expect, it } from 'vitest';
import { armarSystem } from './prompt';

describe('armarSystem', () => {
  it('un bloque cacheado con reglas y ficha, presentándose con el nombre del bot', () => {
    const s = armarSystem('# Proyecto: Torre Alba\nFICHA', { nombre_bot: 'Sofía', criterio_aviso: null }, 'Torre Alba');
    expect(s).toHaveLength(1);
    expect(s[0].type).toBe('text');
    expect(s[0].cache_control).toEqual({ type: 'ephemeral' });
    const t = s[0].text;
    expect(t).toContain('Torre Alba');
    expect(t).toContain('Sofía');
    expect(t).toContain('asistente virtual');
    expect(t).toContain('avisar_vendedor');
    expect(t).toContain('lo consulto con el equipo');
    // La ficha va al final.
    expect(t.trimEnd().endsWith('# Proyecto: Torre Alba\nFICHA')).toBe(true);
  });

  it('indica usar simular_financiacion y no presentar el simulador de referencia como oferta', () => {
    const t = armarSystem('F', { nombre_bot: null, criterio_aviso: null }, 'Torre Alba')[0].text;
    expect(t).toContain('simular_financiacion');
    expect(t).toContain('Simulador de cuotas de referencia');
    expect(t).toContain('si no hay planes ni condiciones cargadas, decí que lo consultás con el equipo');
  });

  it('sin nombre se presenta como asistente virtual del proyecto', () => {
    const t = armarSystem('F', { nombre_bot: '  ', criterio_aviso: null }, 'Torre Alba')[0].text;
    expect(t).toContain('el asistente virtual de Torre Alba');
    expect(t).not.toContain('te presentás como');
  });

  it('incluye el criterio de aviso del proyecto cuando existe', () => {
    const con = armarSystem('F', { nombre_bot: null, criterio_aviso: 'Avisar si pregunta por cocheras' }, 'P')[0].text;
    const sin = armarSystem('F', { nombre_bot: null, criterio_aviso: null }, 'P')[0].text;
    expect(con).toContain('Avisar si pregunta por cocheras');
    expect(sin).not.toContain('Criterio del equipo');
  });

  it('es determinístico', () => {
    const a = armarSystem('F', { nombre_bot: 'Sofía', criterio_aviso: 'c' }, 'P');
    const b = armarSystem('F', { nombre_bot: 'Sofía', criterio_aviso: 'c' }, 'P');
    expect(a).toEqual(b);
  });

  it('sin canal es el system de WhatsApp de siempre', () => {
    const bot = { nombre_bot: 'Sofía', criterio_aviso: 'c' };
    expect(armarSystem('F', bot, 'P')).toEqual(armarSystem('F', bot, 'P', 'whatsapp'));
    expect(armarSystem('F', bot, 'P')[0].text).toContain('Atendés por WhatsApp');
  });

  it('canal web: habla del chat del sitio y pide el contacto antes de avisar o agendar', () => {
    const t = armarSystem('F', { nombre_bot: null, criterio_aviso: null }, 'Torre Alba', 'web')[0].text;
    expect(t).not.toContain('por WhatsApp');
    expect(t).not.toContain('como en WhatsApp');
    expect(t).toContain('chat del sitio');
    expect(t).toContain('antes de avisar al equipo o agendar una visita, pedí nombre y un teléfono o email');
    expect(t).toContain('avisar_vendedor');
    expect(t.trimEnd().endsWith('F')).toBe(true);
  });

  it('en la web responde en el idioma del cliente, por defecto el de la página', () => {
    const bot = { nombre_bot: null, criterio_aviso: null };
    const en = armarSystem('F', bot, 'P', 'web', 'en')[0].text;
    expect(en).toContain('inglés');
    expect(en).toContain('en el idioma en que escribe el cliente');
    expect(armarSystem('F', bot, 'P', 'web')[0].text).toContain('castellano');
    // WhatsApp no cambia, sea cual sea el idioma que se le pase.
    expect(armarSystem('F', bot, 'P', 'whatsapp', 'en')).toEqual(armarSystem('F', bot, 'P'));
    expect(armarSystem('F', bot, 'P')[0].text).not.toContain('idioma en que escribe');
  });

  it('canal web es determinístico', () => {
    const bot = { nombre_bot: 'Sofía', criterio_aviso: 'c' };
    expect(armarSystem('F', bot, 'P', 'web')).toEqual(armarSystem('F', bot, 'P', 'web'));
  });
});

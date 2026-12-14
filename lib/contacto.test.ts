import { describe, it, expect, vi } from 'vitest';
import { normalizarEmailAvisos, normalizarWhatsapp, resolverContacto, mensajeConsulta, urlWhatsapp, abrirWhatsapp } from './contacto';
import { crearT } from '@/lib/i18n/t';
import { getProjectTypeConfig } from '@/lib/project-types';
import type { Unit } from '@/types';

describe('normalizarWhatsapp', () => {
  it('deja solo los dígitos de un número con formato humano', () => {
    expect(normalizarWhatsapp('+54 9 351 455-6677')).toBe('5493514556677');
  });
  it('rechaza menos de 8 o más de 15 dígitos', () => {
    expect(normalizarWhatsapp('1234567')).toBeNull();
    expect(normalizarWhatsapp('1234567890123456')).toBeNull();
  });
  it('rechaza un número con letras', () => {
    expect(normalizarWhatsapp('54911abc5566')).toBeNull();
  });
  it('vacío o null → null', () => {
    expect(normalizarWhatsapp('')).toBeNull();
    expect(normalizarWhatsapp(null)).toBeNull();
    expect(normalizarWhatsapp(undefined)).toBeNull();
  });
});

describe('resolverContacto', () => {
  it('sin nada configurado: formulario, sin número', () => {
    expect(resolverContacto({}, '')).toEqual({ modo: 'formulario', whatsapp: null });
  });
  it('WhatsApp con el número del bot', () => {
    expect(resolverContacto({ contacto_modo: 'whatsapp', contacto_whatsapp_origen: 'bot' }, '5493510000000'))
      .toEqual({ modo: 'whatsapp', whatsapp: '5493510000000' });
  });
  it('WhatsApp con origen bot pero sin bot (ej. vista previa): cae al formulario', () => {
    expect(resolverContacto({ contacto_modo: 'whatsapp', contacto_whatsapp_origen: 'bot' }, ''))
      .toEqual({ modo: 'formulario', whatsapp: null });
  });
  it('WhatsApp con número manual, aunque no haya bot', () => {
    expect(resolverContacto({ contacto_modo: 'whatsapp', contacto_whatsapp_origen: 'manual', contacto_whatsapp_manual: '5491122334455' }, ''))
      .toEqual({ modo: 'whatsapp', whatsapp: '5491122334455' });
  });
  it('WhatsApp con origen manual y el campo vacío: cae al formulario', () => {
    expect(resolverContacto({ contacto_modo: 'whatsapp', contacto_whatsapp_origen: 'manual', contacto_whatsapp_manual: null }, '5493510000000'))
      .toEqual({ modo: 'formulario', whatsapp: null });
  });
  it('en modo formulario igual expone el número manual (lo usa el botón del modal)', () => {
    expect(resolverContacto({ contacto_modo: 'formulario', contacto_whatsapp_origen: 'manual', contacto_whatsapp_manual: '5491122334455' }, '5493510000000'))
      .toEqual({ modo: 'formulario', whatsapp: '5491122334455' });
  });
  it('un modo desconocido se toma como formulario', () => {
    expect(resolverContacto({ contacto_modo: 'raro' }, '5493510000000').modo).toBe('formulario');
  });
});

describe('mensajeConsulta', () => {
  const typeConfig = getProjectTypeConfig('edificio', 'venta', 'es');
  const unit = { dbId: 'u1', name: '3B', modelName: 'Tipo A', floor: 3 } as unknown as Unit;

  it('sin unidad: el mensaje genérico del proyecto', () => {
    const t = crearT('es');
    expect(mensajeConsulta({ unit: null, typeConfig, t })).toBe(t('sitio.lead.msgProyecto'));
  });
  it('el mensaje inicial manda (ej. la cuota de la calculadora)', () => {
    expect(mensajeConsulta({ unit: null, initialMessage: 'x', typeConfig, t: crearT('es') })).toBe('x');
  });
  it('con unidad: incluye la unidad, el modelo y el piso', () => {
    const msg = mensajeConsulta({ unit, typeConfig, t: crearT('es') });
    expect(msg).toContain('3B');
    expect(msg).toContain('Tipo A');
    expect(msg).toContain('piso 3');
  });
  it('en inglés sale en inglés', () => {
    const en = mensajeConsulta({ unit, typeConfig: getProjectTypeConfig('edificio', 'venta', 'en'), t: crearT('en') });
    expect(en).toContain('floor 3');
    expect(en).not.toBe(mensajeConsulta({ unit, typeConfig, t: crearT('es') }));
  });
});

describe('urlWhatsapp', () => {
  it('arma el link de wa.me con el texto codificado', () => {
    expect(urlWhatsapp('+54 9 11', 'hola qué tal')).toBe('https://wa.me/54911?text=hola%20qu%C3%A9%20tal');
  });
});

describe('abrirWhatsapp', () => {
  it('abre una pestaña nueva', () => {
    const win = { open: vi.fn(() => ({}) as Window), location: { href: 'https://sitio' } };
    abrirWhatsapp('https://wa.me/1?text=x', win);
    expect(win.open).toHaveBeenCalledWith('https://wa.me/1?text=x', '_blank');
    expect(win.location.href).toBe('https://sitio');
  });

  it('si el navegador la bloquea (ej. navegador de una app), va a WhatsApp en la misma pestaña', () => {
    const win = { open: vi.fn(() => null), location: { href: 'https://sitio' } };
    abrirWhatsapp('https://wa.me/1?text=x', win);
    expect(win.location.href).toBe('https://wa.me/1?text=x');
  });
});

describe('normalizarEmailAvisos', () => {
  it('saca espacios y pasa a minúsculas', () => {
    expect(normalizarEmailAvisos('  Santiagobianchie@Gmail.com ')).toBe('santiagobianchie@gmail.com');
  });
  it('vacío, null o inválido → null', () => {
    for (const v of ['', '   ', null, undefined, 'santiago', 'a@b', 'a b@c.com']) expect(normalizarEmailAvisos(v)).toBeNull();
  });
});

import { describe, it, expect } from 'vitest';
import { demoHref, landingDemo, whatsappVentasHref } from './landing';

describe('demoHref', () => {
  it('sin proyecto de ejemplo no hay link', () => {
    expect(demoHref(false, null)).toBeNull();
    expect(demoHref(true, '   ')).toBeNull();
  });

  it('arma el link al sitio del proyecto, con el chat abierto si se pide', () => {
    expect(demoHref(false, 'torre-sol')).toBe('/proyecto/torre-sol');
    expect(demoHref(true, ' torre-sol ')).toBe('/proyecto/torre-sol?chat=1');
  });
});

describe('landingDemo', () => {
  it('sin slug o sin proyecto publicado no hay links', () => {
    expect(landingDemo(null, { chat: {} })).toBeNull();
    expect(landingDemo('torre-sol', undefined)).toBeNull();
  });

  it('publicado con chat: proyecto y asistente', () => {
    expect(landingDemo('torre-sol', { chat: { nombreBot: null } })).toEqual({
      proyecto: '/proyecto/torre-sol',
      asistente: '/proyecto/torre-sol?chat=1',
    });
  });

  it('publicado sin chat: solo el proyecto', () => {
    expect(landingDemo('torre-sol', {})).toEqual({ proyecto: '/proyecto/torre-sol', asistente: null });
  });
});

describe('whatsappVentasHref', () => {
  it('sin número (o con uno que no alcanza) no hay link', () => {
    expect(whatsappVentasHref(null)).toBeNull();
    expect(whatsappVentasHref('12-34')).toBeNull();
  });

  it('deja solo los dígitos y escribe el primer mensaje', () => {
    const href = whatsappVentasHref('+54 9 11 5555-1234');
    expect(href).toMatch(/^https:\/\/wa\.me\/5491155551234\?text=/);
    expect(decodeURIComponent(href!.split('text=')[1])).toBe('Hola, quiero conocer Atrium para mi desarrollo.');
  });
});

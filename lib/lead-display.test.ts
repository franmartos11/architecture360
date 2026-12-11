import { describe, it, expect } from 'vitest';
import { leadDisplayName, leadUnitName, messagePreview, whatsappGreeting, withWhatsappText } from './lead-display';

describe('lead-display', () => {
  it('"General" (los formularios sin unidad) y vacío no son una unidad', () => {
    expect(leadUnitName('General')).toBeNull();
    expect(leadUnitName(' general ')).toBeNull();
    expect(leadUnitName('')).toBeNull();
    expect(leadUnitName(null)).toBeNull();
    expect(leadUnitName('D2-A')).toBe('D2-A');
  });
  it('nombre para mostrar: nombre, si no mail, si no teléfono', () => {
    expect(leadDisplayName({ name: 'Ana', email: 'a@b.c' })).toBe('Ana');
    expect(leadDisplayName({ name: '  ', email: 'a@b.c', phone: '11' })).toBe('a@b.c');
    expect(leadDisplayName({ name: null, email: null, phone: '1155' })).toBe('1155');
    expect(leadDisplayName({ name: null })).toBe('Sin nombre');
  });
  it('primer renglón con texto del mensaje', () => {
    expect(messagePreview('\n  Hola, quiero visitar \nel sábado')).toBe('Hola, quiero visitar');
    expect(messagePreview('   ')).toBeNull();
    expect(messagePreview(null)).toBeNull();
  });
});

describe('whatsappGreeting', () => {
  it('saluda por el primer nombre y dice por qué consultó', () => {
    expect(whatsappGreeting({ name: 'Lucía Fernández', unitName: 'D2-A', projectName: 'Torre Norte' })).toBe('¡Hola Lucía! Te escribo por tu consulta sobre la unidad D2-A de Torre Norte.');
    expect(whatsappGreeting({ name: null, unitName: null, projectName: 'Torre Norte' })).toBe('¡Hola! Te escribo por tu consulta sobre Torre Norte.');
    expect(whatsappGreeting({ name: '  ', unitName: null, projectName: '' })).toBe('¡Hola! Te escribo por tu consulta.');
  });
  it('agrega el texto al link de wa.me', () => {
    expect(withWhatsappText('https://wa.me/5491155550000', '¡Hola Ana!')).toBe('https://wa.me/5491155550000?text=%C2%A1Hola%20Ana!');
  });
});

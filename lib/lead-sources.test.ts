import { describe, it, expect } from 'vitest';
import { SOURCE_LABELS, arrivalText, sourceLabel, sourceOrigin, isSiteSource } from './lead-sources';

describe('lead-sources', () => {
  it('nombres cortos de cada origen, incluida la carga manual', () => {
    expect(SOURCE_LABELS.manual).toBe('Carga manual');
    expect(sourceLabel('whatsapp_bot')).toBe('WhatsApp');
    expect(sourceLabel('chat_web')).toBe('Chat del sitio');
    expect(sourceLabel('sitio')).toBe('Sitio');
    expect(sourceLabel('web')).toBe('Sitio');
    expect(sourceLabel('manual')).toBe('Carga manual');
    expect(sourceLabel('home_contact_form')).toBe('Formulario del sitio');
    expect(sourceLabel('form_modal')).toBe('Formulario del sitio');
  });
  it('un origen desconocido se muestra tal cual; sin origen, null', () => {
    expect(sourceLabel('instagram')).toBe('instagram');
    expect(sourceLabel(null)).toBeNull();
    expect(sourceLabel('')).toBeNull();
  });
  it('la frase del "Consultó por…" se lee natural', () => {
    expect(sourceOrigin('whatsapp_bot')).toBe('desde WhatsApp');
    expect(sourceOrigin('chat_web')).toBe('desde el chat del sitio');
    expect(sourceOrigin('sitio')).toBe('desde el sitio');
    expect(sourceOrigin('manual')).toBe('(carga manual)');
    expect(sourceOrigin('home_contact_form')).toBe('desde el formulario del sitio');
    expect(sourceOrigin('instagram')).toBe('desde instagram');
    expect(sourceOrigin(null)).toBeNull();
  });
  it('texto de llegada del historial', () => {
    expect(arrivalText('whatsapp_bot')).toBe('Llegó por WhatsApp');
    expect(arrivalText('chat_web')).toBe('Llegó por el chat del sitio');
    expect(arrivalText('sitio')).toBe('Llegó por el formulario del sitio');
    expect(arrivalText('manual')).toBe('Cargada a mano');
    expect(arrivalText('form_modal')).toBe('Llegó por el formulario del sitio');
    expect(arrivalText(null)).toBe('Llegó la consulta');
  });
});

describe('isSiteSource', () => {
  it('chat y formularios del sitio sí; WhatsApp, carga manual, desconocido y vacío no', () => {
    for (const s of ['chat_web', 'sitio', 'web', 'home_contact_form', 'form_modal']) expect(isSiteSource(s)).toBe(true);
    for (const s of ['whatsapp_bot', 'manual', 'instagram', '', null, undefined]) expect(isSiteSource(s)).toBe(false);
  });
});

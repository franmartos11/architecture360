// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MarcaIdioma, linkWhatsappLead } from './leads-ui';

afterEach(cleanup);

describe('MarcaIdioma', () => {
  it('lead en inglés: muestra EN con el título', () => {
    render(<MarcaIdioma locale="en" />);
    expect(screen.getByText('EN').getAttribute('title')).toBe('Habla inglés');
  });
  it('lead en castellano o sin dato: nada', () => {
    const { container } = render(<><MarcaIdioma locale="es" /><MarcaIdioma /></>);
    expect(container.textContent).toBe('');
  });
});

describe('linkWhatsappLead', () => {
  const base = { name: 'Bob Smith', unit_name: 'D2-A', phone: '+54 9 351 555-1234' };
  it('en inglés el saludo sale en inglés', () => {
    const url = linkWhatsappLead({ ...base, locale: 'en' })!;
    expect(url.startsWith('https://wa.me/5493515551234?text=')).toBe(true);
    expect(decodeURIComponent(url.split('text=')[1])).toBe("Hi Bob! I'm writing about your inquiry on unit D2-A.");
  });
  it('en castellano, el saludo de siempre', () => {
    expect(decodeURIComponent(linkWhatsappLead(base)!.split('text=')[1])).toContain('Te escribo por tu consulta');
  });
  it('sin teléfono: null', () => {
    expect(linkWhatsappLead({ ...base, phone: null })).toBeNull();
  });
});

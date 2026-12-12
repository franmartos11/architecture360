// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import PrimerosPasos from './PrimerosPasos';
import type { PrimerosPasos as Datos } from '@/lib/company/primeros-pasos';

const datos: Datos = {
  pasos: [
    { key: 'proyecto', label: 'Creá tu primer proyecto', done: true, href: '/admin/proyectos' },
    { key: 'obligatorio', label: 'Cargá lo mínimo para publicar', done: false, href: '/admin/sitio' },
    { key: 'equipo', label: 'Invitá a tu equipo', done: false, href: '/admin/empresa' },
  ],
};

const fetchMock = vi.fn();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('PrimerosPasos', () => {
  it('sin datos no muestra nada', () => {
    const { container } = render(<PrimerosPasos datos={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('lista los pasos con su link y cuántos van hechos', () => {
    render(<PrimerosPasos datos={datos} />);
    expect(screen.getByText('Primeros pasos · 1 de 3')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Cargá lo mínimo para publicar/ }).getAttribute('href')).toBe('/admin/sitio');
    expect(screen.getByRole('link', { name: /Creá tu primer proyecto/ }).textContent).toContain('(hecho)');
    expect(screen.getByRole('link', { name: /Invitá a tu equipo/ }).textContent).toContain('(falta)');
  });

  it('Ocultar llama a DELETE y saca la tarjeta', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
    render(<PrimerosPasos datos={datos} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar' }));
    await waitFor(() => expect(screen.queryByText(/Primeros pasos/)).toBeNull());
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/empresa/primeros-pasos', { method: 'DELETE' });
  });

  it('si falla, sigue visible y avisa', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Solo un administrador de la empresa puede hacer esto.' }) });
    render(<PrimerosPasos datos={datos} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Solo un administrador');
    expect(screen.getByText('Primeros pasos · 1 de 3')).toBeTruthy();
  });

  it('si la red falla, avisa con un texto general', async () => {
    fetchMock.mockRejectedValue(new Error('red'));
    render(<PrimerosPasos datos={datos} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar' }));
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudo ocultar');
  });
});

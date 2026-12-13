// @vitest-environment jsdom
import { describe, expect, it, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AdminErrorState from './AdminErrorState';

afterEach(() => cleanup());

describe('AdminErrorState', () => {
  it('reintenta, ofrece salida a Mis proyectos y muestra el código para soporte', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const retry = vi.fn();
    render(<AdminErrorState error={Object.assign(new Error('x'), { digest: 'd1' })} retry={retry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Ir a Mis proyectos' }).getAttribute('href')).toBe('/admin/proyectos');
    expect(screen.getByText('d1')).toBeTruthy();
  });

  it('en Plataforma vuelve a Plataforma', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<AdminErrorState error={new Error('x')} retry={() => {}} backHref="/admin/plataforma" backLabel="Ir a Plataforma" />);
    expect(screen.getByRole('link', { name: 'Ir a Plataforma' }).getAttribute('href')).toBe('/admin/plataforma');
  });
});

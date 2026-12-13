// @vitest-environment jsdom
import { describe, expect, it, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider } from '@/lib/i18n/client';
import { ProjectBasePathProvider } from '@/lib/project-base-path-context';

let pathname = '/proyecto/demo';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

import ProjectError from './error';
import ProjectPageError from './[slug]/error';

afterEach(() => {
  cleanup();
  pathname = '/proyecto/demo';
});

const error = Object.assign(new Error('caído'), { digest: 'abc123' });

// Las pantallas de error del sitio las ve el comprador: van en su idioma, sin
// marca de Atrium, y "Reintentar" vuelve a pedir la página al servidor.
describe('error del proyecto entero (app/proyecto/error.tsx)', () => {
  it('castellano por defecto, con reintentar y el código para soporte', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const retry = vi.fn();
    render(<ProjectError error={error} unstable_retry={retry} />);
    expect(screen.getByRole('heading', { name: 'No pudimos cargar esta página' })).toBeTruthy();
    expect(screen.getByText('Código de error: abc123')).toBeTruthy();
    expect(screen.queryByText(/Atrium/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('en inglés si la dirección tiene /en (dominio raíz o propio)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const p of ['/proyecto/demo/en/unidades', '/en', '/en/ubicacion']) {
      pathname = p;
      render(<ProjectError error={error} unstable_retry={() => {}} />);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
      cleanup();
    }
  });
});

describe('error de una página del proyecto (app/proyecto/[slug]/error.tsx)', () => {
  it('lleva al inicio del proyecto, en el idioma del sitio', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <LocaleProvider locale="en" disponibles={['es', 'en']}>
        <ProjectBasePathProvider basePath="/proyecto/demo/en">
          <ProjectPageError error={error} unstable_retry={() => {}} />
        </ProjectBasePathProvider>
      </LocaleProvider>,
    );
    expect(screen.getByRole('heading', { name: "We couldn't load this page" })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to home' }).getAttribute('href')).toBe('/proyecto/demo/en');
  });

  it('en el subdominio propio (base vacía) el inicio es /', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ProjectPageError error={error} unstable_retry={() => {}} />);
    expect(screen.getByRole('link', { name: 'Ir al inicio' }).getAttribute('href')).toBe('/');
  });
});

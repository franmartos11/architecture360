// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const nav = vi.hoisted(() => ({ pathname: '/proyecto/torre/unidades' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

import SugerenciaIdioma, { IDIOMA_ELEGIDO_KEY } from './SugerenciaIdioma';
import { LocaleProvider } from '@/lib/i18n/client';
import { ProjectBasePathProvider } from '@/lib/project-base-path-context';

const idiomasNavegador = (langs: string[]) => {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(langs);
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(langs[0] ?? '');
};

const frenar = (e: Event) => e.preventDefault();
beforeEach(() => {
  document.addEventListener('click', frenar, true);
  window.localStorage.clear();
  idiomasNavegador(['en-US', 'es']);
});
afterEach(() => {
  document.removeEventListener('click', frenar, true);
  cleanup();
  vi.restoreAllMocks();
});

const montar = (locale: 'es' | 'en' = 'es', disponibles: ('es' | 'en')[] = ['es', 'en']) =>
  render(
    <LocaleProvider locale={locale} disponibles={disponibles}>
      <ProjectBasePathProvider basePath="/proyecto/torre">
        <SugerenciaIdioma />
      </ProjectBasePathProvider>
    </LocaleProvider>,
  );

describe('SugerenciaIdioma', () => {
  it('navegador en inglés, página en castellano con inglés activo: aparece', () => {
    montar();
    const link = screen.getByRole('link', { name: 'View this site in English' });
    expect(link.getAttribute('href')).toBe('/proyecto/torre/en/unidades');
    expect(link.getAttribute('hreflang')).toBe('en');
  });

  it('no aparece si el proyecto no tiene inglés, si la página ya está en inglés o si el navegador no está en inglés', () => {
    montar('es', ['es']);
    expect(screen.queryByRole('link')).toBeNull();
    cleanup();
    montar('en', ['es', 'en']);
    expect(screen.queryByRole('link')).toBeNull();
    cleanup();
    idiomasNavegador(['es-AR', 'en']);
    montar();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('cerrarla la oculta y no vuelve', () => {
    montar();
    fireEvent.click(screen.getByRole('button', { name: 'Close language suggestion' }));
    expect(screen.queryByRole('link')).toBeNull();
    expect(window.localStorage.getItem(IDIOMA_ELEGIDO_KEY)).toBe('es');
    cleanup();
    montar();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('hacer clic en el link guarda en', () => {
    montar();
    const link = screen.getByRole('link', { name: 'View this site in English' });
    fireEvent.click(link);
    expect(window.localStorage.getItem(IDIOMA_ELEGIDO_KEY)).toBe('en');
  });

  it('con el almacenamiento bloqueado igual se cierra', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado'); });
    montar();
    fireEvent.click(screen.getByRole('button', { name: 'Close language suggestion' }));
    expect(screen.queryByRole('link')).toBeNull();
  });
});

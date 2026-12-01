// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { LocaleProvider } from '@/lib/i18n/client';
import { en } from '@/lib/i18n/messages/en';

vi.mock('@/lib/project-base-path-context', () => ({ useProjectBasePath: () => '/proyecto/torre' }));
import ProjectError from './error';

afterEach(() => cleanup());

describe('error del sitio del proyecto', () => {
  it('en castellano: reintentar llama a reset y el link va al inicio del proyecto', () => {
    const reset = vi.fn();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ProjectError error={new Error('x')} reset={reset} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(reset).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Ir al inicio del proyecto' }).getAttribute('href')).toBe('/proyecto/torre');
    spy.mockRestore();
  });

  it('en inglés, con el diccionario que manda el servidor', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<LocaleProvider locale="en" disponibles={['es', 'en']} mensajes={en}><ProjectError error={new Error('x')} reset={() => {}} /></LocaleProvider>);
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeTruthy();
    spy.mockRestore();
  });
});

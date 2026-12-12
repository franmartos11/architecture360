// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HechoConAtrium from './HechoConAtrium';

afterEach(cleanup);

describe('HechoConAtrium', () => {
  it('sin isTrial no muestra nada', () => {
    const { container } = render(<HechoConAtrium label="Hecho con Atrium" />);
    expect(container.innerHTML).toBe('');
    cleanup();
    expect(render(<HechoConAtrium isTrial={false} label="Hecho con Atrium" />).container.innerHTML).toBe('');
  });

  it('con isTrial es un link discreto a la home de Atrium', () => {
    render(<HechoConAtrium isTrial label="Hecho con Atrium" />);
    expect(screen.getByRole('link', { name: 'Hecho con Atrium' }).getAttribute('href')).toBe('/');
  });
});

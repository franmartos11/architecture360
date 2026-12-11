// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Suspense } from 'react';
import { render, screen, act, cleanup } from '@testing-library/react';
import UncontactedBadge from './UncontactedBadge';

afterEach(cleanup);

describe('UncontactedBadge', () => {
  it('con una promesa que resuelve 3 termina mostrando 3', async () => {
    await act(async () => {
      render(
        <Suspense fallback={null}>
          <UncontactedBadge count={Promise.resolve(3)} />
        </Suspense>,
      );
    });
    expect((await screen.findByLabelText('3 sin contactar')).textContent).toBe('3');
  });

  it('con un número muestra el valor', () => {
    render(<UncontactedBadge count={5} />);
    expect(screen.getByLabelText('5 sin contactar')).toBeTruthy();
  });

  it('con 0 no muestra nada', () => {
    const { container } = render(<UncontactedBadge count={0} />);
    expect(container.textContent).toBe('');
  });

  it('con una promesa que resuelve 0 no muestra nada', async () => {
    let container!: HTMLElement;
    await act(async () => {
      ({ container } = render(
        <Suspense fallback={null}>
          <UncontactedBadge count={Promise.resolve(0)} />
        </Suspense>,
      ));
    });
    expect(container.textContent).toBe('');
  });
});

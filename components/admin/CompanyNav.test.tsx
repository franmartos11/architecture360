// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

vi.mock('next/navigation', () => ({ usePathname: () => '/admin/tablero' }));

import CompanyNav from './CompanyNav';

afterEach(cleanup);

describe('CompanyNav', () => {
  it('muestra Equipo fuera de soporte', () => {
    render(<CompanyNav role="administrador" uncontacted={0} />);
    expect(screen.getByText('Equipo')).toBeTruthy();
  });

  it('oculta Equipo en soporte y deja el resto', () => {
    render(<CompanyNav role="administrador" uncontacted={0} support />);
    expect(screen.queryByText('Equipo')).toBeNull();
    expect(screen.getByText('Proyectos')).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@/components/ui/TransitionUtils', () => ({
  TransitionLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('@/components/ui/Reveal', () => ({ default: ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={className}>{children}</div> }));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

import LandingNav from './LandingNav';
import LandingFooter from './LandingFooter';

afterEach(cleanup);

describe('Nav y pie de la landing', () => {
  it('la barra ofrece Probar gratis (escritorio y móvil) hacia el alta', () => {
    render(<LandingNav />);
    fireEvent.click(screen.getByLabelText('Abrir menú'));
    const links = screen.getAllByText('Probar gratis');
    expect(links).toHaveLength(2);
    for (const l of links) expect(l.closest('a')?.getAttribute('href')).toBe('/admin/signup');
    expect(screen.queryByText('Pedir acceso')).toBeNull();
  });

  it('el pie ofrece Probar 30 días gratis hacia el alta', () => {
    render(<LandingFooter />);
    expect(screen.getByText('Probar 30 días gratis').closest('a')?.getAttribute('href')).toBe('/admin/signup');
  });
});

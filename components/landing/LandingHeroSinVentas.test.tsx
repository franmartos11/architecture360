// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

vi.mock('@/lib/landing', () => ({ whatsappVentasHref: () => null }));
vi.mock('@/components/ui/TransitionUtils', () => ({
  TransitionLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('next/image', () => ({ default: () => null }));

import LandingHero from './LandingHero';

afterEach(cleanup);

describe('LandingHero sin número de ventas', () => {
  it('no muestra Hablar con ventas pero sí la prueba gratis', () => {
    render(<LandingHero demo={null} />);
    expect(screen.queryByText('Hablar con ventas')).toBeNull();
    expect(screen.getByText('Probar 30 días gratis')).toBeTruthy();
  });
});

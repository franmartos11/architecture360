// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { whatsappVentasHref } from '@/lib/landing';

vi.mock('@/components/ui/TransitionUtils', () => ({
  TransitionLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('@/components/ui/Reveal', () => ({ default: ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={className}>{children}</div> }));
vi.mock('next/image', () => ({ default: () => null }));

import LandingHero from './LandingHero';

afterEach(cleanup);

describe('LandingHero', () => {
  it('CTA principal: prueba gratis hacia el alta', () => {
    render(<LandingHero demo={null} />);
    expect(screen.getByText('Probar 30 días gratis').closest('a')?.getAttribute('href')).toBe('/admin/signup');
    expect(screen.queryByText('Pedir acceso')).toBeNull();
  });

  it('Hablar con ventas lleva al WhatsApp de ventas en pestaña nueva', () => {
    render(<LandingHero demo={null} />);
    const a = screen.getByText('Hablar con ventas').closest('a')!;
    expect(a.getAttribute('href')).toBe(whatsappVentasHref());
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

let path = '/admin/tablero';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { signOut: async () => {} } }) }));
vi.mock('@/components/ui/TransitionUtils', () => ({
  TransitionLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import AppShell from './AppShell';

afterEach(cleanup);

const base = { userEmail: 'f@x.com', profileHandle: 'fran', avatarImage: null, companyName: 'Acme', isPlatformAdmin: false, canSeeDashboard: true };

describe('AppShell', () => {
  it('barra de empresa: logo y cuenta, sin links de secciones ni Plataforma', () => {
    path = '/admin/tablero';
    const { container } = render(<AppShell {...base} />);
    expect(container.querySelector('header')?.className).toContain('bg-trevo-dark');
    expect(container.querySelector('a[href="/admin/consultas"]')).toBeNull();
    expect(container.querySelector('a[href="/admin/visitas"]')).toBeNull();
    expect(container.querySelector('[data-app-nav-row]')).toBeNull();
    expect(screen.queryByText('Plataforma')).toBeNull();
    expect(screen.getByLabelText('Menú de cuenta')).toBeTruthy();
    expect(container.querySelector('a[href="/admin/tablero"]')).toBeTruthy();
  });

  it('admin global: botón Plataforma', () => {
    path = '/admin/tablero';
    render(<AppShell {...base} isPlatformAdmin />);
    expect(screen.getAllByText('Plataforma').length).toBeGreaterThan(0);
  });

  it('en Plataforma: logo Plataforma y vuelta a la empresa propia, sin links de secciones', () => {
    path = '/admin/plataforma/empresas';
    const { container } = render(<AppShell {...base} isPlatformAdmin ownCompanyName="Mi empresa" />);
    expect(container.querySelector('header')?.className).toContain('bg-trevo-dark');
    expect(screen.getByText('Mi empresa')).toBeTruthy();
    expect(screen.getByText('Plataforma')).toBeTruthy();
    expect(container.querySelector('a[href="/admin/plataforma/empresas"]')).toBeNull();
  });

  it('sin sesión: Ingresar', () => {
    path = '/';
    render(<AppShell {...base} userEmail={null} companyName={null} canSeeDashboard={false} />);
    expect(screen.getByText('Ingresar')).toBeTruthy();
    expect(screen.getByText('Probar 30 días gratis').closest('a')?.getAttribute('href')).toBe('/admin/signup');
    expect(screen.queryByText('Pedir acceso')).toBeNull();
  });
});

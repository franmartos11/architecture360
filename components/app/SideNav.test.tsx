// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';

let path = '/admin/consultas';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
vi.mock('@/components/ui/TransitionUtils', () => ({
  TransitionLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import SideNav from './SideNav';
import { companyNavItems, PLATFORM_NAV } from '@/lib/admin-nav';
import { notifyLeadsChanged } from '@/lib/leads-events';

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });

const stubCount = (count: number) => {
  const fetchMock = vi.fn(async (...args: unknown[]) => new Response(JSON.stringify({ count, url: args[0] })));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const items = companyNavItems({ role: 'administrador', inSupport: false });

describe('SideNav', () => {
  it('lista los ítems, con título y subtítulo', () => {
    render(<SideNav variant="company" items={items} title="Acme" subtitle="Soporte" />);
    for (const l of ['Tablero', 'Consultas', 'Visitas', 'Proyectos', 'Equipo']) expect(screen.getByRole('link', { name: new RegExp(l) })).toBeTruthy();
    expect(screen.getByText('Acme')).toBeTruthy();
    expect(screen.getByText('Soporte')).toBeTruthy();
    expect(screen.getByText('Empresa')).toBeTruthy();
  });

  it('Equipo va al final, tras una línea (como Configuración en el proyecto)', () => {
    render(<SideNav variant="company" items={items} title="Acme" />);
    const links = screen.getAllByRole('link');
    expect(links.at(-1)?.textContent).toBe('Equipo');
    expect(links.at(-1)?.parentElement?.className).toContain('border-t');
    expect(screen.getByRole('link', { name: /Proyectos/ }).parentElement?.className).not.toContain('border-t');
  });

  it('marca la activa con aria-current="page"', () => {
    path = '/admin/consultas';
    render(<SideNav variant="company" items={items} title="Acme" />);
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current).toHaveLength(1);
    expect(current[0].textContent).toContain('Consultas');
  });

  it('en el celular, arriba dice en qué sección estás (las pantallas ya no tienen título visible)', () => {
    path = '/admin/visitas';
    const { container } = render(<SideNav variant="company" items={items} title="Acme" />);
    const current = container.querySelector('[data-current-section]');
    expect(current?.textContent).toBe('Visitas');
    expect(current?.className).toMatch(/(^| )md:hidden( |$)/);
  });

  it('muestra el número de Consultas', () => {
    path = '/admin/tablero';
    render(<SideNav variant="company" items={items} uncontacted={3} title="Acme" />);
    expect(screen.getByLabelText('3 sin contactar')).toBeTruthy();
  });

  it('cambió una consulta (evento): pide solo el número y lo actualiza', async () => {
    path = '/admin/consultas';
    const fetchMock = stubCount(5);
    await act(async () => { render(<SideNav variant="company" items={items} uncontacted={Promise.resolve(3)} title="Acme" />); });
    expect(await screen.findByLabelText('3 sin contactar')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled(); // antes de un evento, el número es el del servidor
    act(() => notifyLeadsChanged());
    expect(await screen.findByLabelText('5 sin contactar')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/empresa/sin-contactar');
  });

  it('si el número nuevo es 0, la burbuja desaparece', async () => {
    path = '/admin/consultas';
    stubCount(0);
    render(<SideNav variant="company" items={items} uncontacted={2} title="Acme" />);
    expect(screen.getByLabelText('2 sin contactar')).toBeTruthy();
    act(() => notifyLeadsChanged());
    await waitFor(() => expect(screen.queryByLabelText('2 sin contactar')).toBeNull());
  });

  it('Plataforma no escucha el aviso de consultas', () => {
    path = '/admin/plataforma';
    const fetchMock = stubCount(5);
    render(<SideNav variant="platform" items={PLATFORM_NAV} title="Plataforma" />);
    act(() => notifyLeadsChanged());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('celular, menú plegado: punto rojo en ☰ y el número en su nombre', async () => {
    path = '/admin/tablero';
    await act(async () => { render(<SideNav variant="company" items={items} uncontacted={Promise.resolve(4)} title="Acme" />); });
    const btn = await screen.findByRole('button', { name: 'Abrir menú (4 sin contactar)' });
    expect(btn.querySelector('[data-unread-dot]')).toBeTruthy();
    fireEvent.click(btn);
    const close = screen.getByRole('button', { name: 'Cerrar menú' });
    expect(close.querySelector('[data-unread-dot]')).toBeNull();
  });

  it('celular, sin consultas sin contactar: ni punto ni número', () => {
    path = '/admin/tablero';
    render(<SideNav variant="company" items={items} uncontacted={0} title="Acme" />);
    const btn = screen.getByRole('button', { name: 'Abrir menú' });
    expect(btn.querySelector('[data-unread-dot]')).toBeNull();
  });

  it('el botón del celular abre y cierra la lista', () => {
    path = '/admin/tablero';
    render(<SideNav variant="company" items={items} title="Acme" />);
    const btn = screen.getByRole('button', { name: 'Abrir menú' });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('navigation').className).toContain('hidden');
    fireEvent.click(btn);
    expect(screen.getByRole('button', { name: 'Cerrar menú' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('navigation').className).not.toMatch(/(^| )hidden( |$)/);
  });

  it('se cierra al cambiar la ruta', () => {
    path = '/admin/tablero';
    const { rerender } = render(<SideNav variant="company" items={items} title="Acme" />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menú' }));
    path = '/admin/visitas';
    rerender(<SideNav variant="company" items={items} title="Acme" />);
    expect(screen.getByRole('button', { name: 'Abrir menú' })).toBeTruthy();
    expect(screen.getByRole('navigation').className).toMatch(/(^| )hidden( |$)/);
  });

  it('variante plataforma: 5 secciones y encabezado Plataforma', () => {
    path = '/admin/plataforma/empresas/1';
    render(<SideNav variant="platform" items={PLATFORM_NAV} title="Plataforma" />);
    expect(screen.getAllByRole('link')).toHaveLength(5);
    expect(screen.getAllByText('Plataforma').length).toBeGreaterThan(0);
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current.map((a) => a.textContent)).toEqual(['Empresas']);
  });
});

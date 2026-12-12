// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/claims', () => ({ getClaimsUser: vi.fn() }));
vi.mock('@/lib/company/projects-data', () => ({ loadProjects: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); }) }));
vi.mock('./ProyectosView', () => ({
  default: (p: { initial: unknown; initialError?: string | null; initialFiltros?: unknown }) => (
    <div data-testid="view" data-data={p.initial ? 'yes' : 'no'} data-error={p.initialError ?? ''} data-filtros={JSON.stringify(p.initialFiltros ?? null)} />
  ),
}));

import { createClient } from '@/lib/supabase/server';
import { getClaimsUser } from '@/lib/supabase/claims';
import { loadProjects } from '@/lib/company/projects-data';
import ProyectosPage from './page';

const supabase = { tag: 'session' };

beforeEach(() => {
  vi.mocked(createClient).mockReset().mockResolvedValue(supabase as never);
  vi.mocked(getClaimsUser).mockReset().mockResolvedValue({ id: 'u1' } as never);
  vi.mocked(loadProjects).mockReset().mockResolvedValue({ projects: [], activeProjectId: null, company: null } as never);
});
afterEach(cleanup);

describe('ProyectosPage', () => {
  it('sin sesión: va al login y no carga', async () => {
    vi.mocked(getClaimsUser).mockResolvedValue(null as never);
    await expect(ProyectosPage()).rejects.toThrow('/admin/login');
    expect(loadProjects).not.toHaveBeenCalled();
  });

  it('carga una sola vez con el cliente de sesión y le pasa la lista a la vista', async () => {
    render(await ProyectosPage());
    expect(loadProjects).toHaveBeenCalledTimes(1);
    expect(loadProjects).toHaveBeenCalledWith(supabase);
    expect(screen.getByTestId('view').dataset.data).toBe('yes');
  });

  it('la búsqueda, el filtro y el orden de la dirección llegan a la vista', async () => {
    render(await ProyectosPage({ searchParams: Promise.resolve({ q: 'torre', estado: 'borradores', orden: 'nombre' }) }));
    expect(JSON.parse(screen.getByTestId('view').dataset.filtros!)).toEqual({ q: 'torre', estado: 'draft', orden: 'nombre' });
  });

  it('loadProjects tira: la vista recibe initialError', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadProjects).mockRejectedValue(new Error('boom'));
    render(await ProyectosPage());
    const v = screen.getByTestId('view');
    expect(v.dataset.error).toBe('No se pudieron cargar tus proyectos.');
    expect(v.dataset.data).toBe('no');
    spy.mockRestore();
  });
});

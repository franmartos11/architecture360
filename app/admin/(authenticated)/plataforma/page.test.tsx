// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock('@/lib/supabase/auth', () => ({ getRequestUser: vi.fn() }));
vi.mock('./_lib/load-initial', () => ({ loadPlatformInitial: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); }) }));
vi.mock('./_components/Resumen', () => ({
  default: (p: { initial?: { error?: string } }) => <div data-testid="resumen" data-error={p.initial?.error ?? ''} />,
}));

import { requirePlatformAdmin } from '@/lib/company/server';
import { getRequestUser } from '@/lib/supabase/auth';
import { loadPlatformInitial } from './_lib/load-initial';
import PlataformaPage from './page';

const admin = { id: 'a1', email: 'x@y.z' };

beforeEach(() => {
  vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue(admin as never);
  vi.mocked(getRequestUser).mockReset().mockResolvedValue(admin as never);
  vi.mocked(loadPlatformInitial).mockReset().mockResolvedValue({ personas: [] });
});
afterEach(cleanup);

describe('PlataformaPage (Resumen)', () => {
  it('sin sesión: va al login y no carga', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    vi.mocked(getRequestUser).mockResolvedValue(null);
    await expect(PlataformaPage()).rejects.toThrow('/admin/login');
    expect(loadPlatformInitial).not.toHaveBeenCalled();
  });

  it('con sesión pero sin ser admin global: va a /admin/acceso', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    await expect(PlataformaPage()).rejects.toThrow('/admin/acceso');
    expect(loadPlatformInitial).not.toHaveBeenCalled();
  });

  it('carga una sola vez (sin soporte) y se la pasa a Resumen', async () => {
    render(await PlataformaPage());
    expect(loadPlatformInitial).toHaveBeenCalledTimes(1);
    expect(loadPlatformInitial).toHaveBeenCalledWith(admin, false);
    expect(screen.getByTestId('resumen')).toBeTruthy();
  });

  it('si la carga falla, Resumen recibe el aviso', async () => {
    vi.mocked(loadPlatformInitial).mockResolvedValue({ error: 'No se pudo cargar el panel. Probá de nuevo en un rato.' });
    render(await PlataformaPage());
    expect(screen.getByTestId('resumen').dataset.error).toBe('No se pudo cargar el panel. Probá de nuevo en un rato.');
  });
});

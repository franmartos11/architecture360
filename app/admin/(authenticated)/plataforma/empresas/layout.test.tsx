// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock('@/lib/supabase/auth', () => ({ getRequestUser: vi.fn() }));
vi.mock('../_lib/load-initial', () => ({ loadPlatformInitial: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); }) }));
vi.mock('../_components/EmpresasShell', () => ({
  default: (p: { children: React.ReactNode; initial?: { personas?: unknown } }) => <div data-testid="shell" data-seeded={p.initial ? 'yes' : 'no'}>{p.children}</div>,
}));

import { requirePlatformAdmin } from '@/lib/company/server';
import { getRequestUser } from '@/lib/supabase/auth';
import { loadPlatformInitial } from '../_lib/load-initial';
import EmpresasLayout from './layout';

const admin = { id: 'a1', email: 'x@y.z' };

beforeEach(() => {
  vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue(admin as never);
  vi.mocked(getRequestUser).mockReset().mockResolvedValue(admin as never);
  vi.mocked(loadPlatformInitial).mockReset().mockResolvedValue({ personas: [] });
});
afterEach(cleanup);

describe('EmpresasLayout', () => {
  it('sin sesión: va al login', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    vi.mocked(getRequestUser).mockResolvedValue(null);
    await expect(EmpresasLayout({ children: null })).rejects.toThrow('/admin/login');
  });

  it('no admin global: va a /admin/acceso', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    await expect(EmpresasLayout({ children: null })).rejects.toThrow('/admin/acceso');
  });

  it('carga la lista una sola vez, con soporte, y la baja al shell', async () => {
    render(await EmpresasLayout({ children: <span>detalle</span> }));
    expect(loadPlatformInitial).toHaveBeenCalledTimes(1);
    expect(loadPlatformInitial).toHaveBeenCalledWith(admin, true);
    expect(screen.getByTestId('shell').dataset.seeded).toBe('yes');
    expect(screen.getByText('detalle')).toBeTruthy();
  });
});

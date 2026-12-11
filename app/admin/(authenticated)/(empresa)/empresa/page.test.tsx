// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ getMyCompany: vi.fn() }));
vi.mock('@/lib/company/empresa-data', () => ({ loadEmpresa: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); }) }));
vi.mock('./EmpresaView', () => ({
  default: (p: { initialData: unknown; initialError?: string | null }) => <div data-testid="view" data-data={p.initialData ? 'yes' : 'no'} data-error={p.initialError ?? ''} />,
}));

import { getMyCompany } from '@/lib/company/server';
import { loadEmpresa } from '@/lib/company/empresa-data';
import EmpresaPage from './page';

const company = { id: 'c1', name: 'Acme' };

beforeEach(() => {
  vi.mocked(getMyCompany).mockReset().mockResolvedValue({ user: {}, company } as never);
  vi.mocked(loadEmpresa).mockReset().mockResolvedValue({ company: {} } as never);
});
afterEach(cleanup);

describe('EmpresaPage', () => {
  it('sin sesión: va al login y no carga', async () => {
    vi.mocked(getMyCompany).mockResolvedValue(null);
    await expect(EmpresaPage()).rejects.toThrow('/admin/login');
    expect(loadEmpresa).not.toHaveBeenCalled();
  });

  it('sin empresa: va a /admin/acceso', async () => {
    vi.mocked(getMyCompany).mockResolvedValue({ user: {}, company: null } as never);
    await expect(EmpresaPage()).rejects.toThrow('/admin/acceso');
  });

  it('carga una sola vez y le pasa los datos a la vista', async () => {
    render(await EmpresaPage());
    expect(loadEmpresa).toHaveBeenCalledTimes(1);
    expect(loadEmpresa).toHaveBeenCalledWith(company);
    expect(screen.getByTestId('view').dataset.data).toBe('yes');
  });

  it('loadEmpresa tira: la vista recibe initialError', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadEmpresa).mockRejectedValue(new Error('boom'));
    render(await EmpresaPage());
    const v = screen.getByTestId('view');
    expect(v.dataset.error).toBe('No se pudo cargar tu empresa. Probá de nuevo en un rato.');
    expect(v.dataset.data).toBe('no');
    spy.mockRestore();
  });
});

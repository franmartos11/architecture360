// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn(), companyProjects: vi.fn() }));
vi.mock('@/lib/company/tablero-data', () => ({ loadTablero: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn(() => { throw new Error('NEXT_REDIRECT'); }) }));
vi.mock('./TableroView', () => ({
  default: (p: { initialData: unknown; initialError?: string | null; initialProject?: string }) => (
    <div data-testid="view" data-data={p.initialData ? 'yes' : 'no'} data-error={p.initialError ?? ''} data-project={p.initialProject ?? ''} />
  ),
}));

import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { loadTablero } from '@/lib/company/tablero-data';
import TableroPage from './page';

const company = { id: 'c1', name: 'Acme' };
const render_ = async (sp: { range?: string; project?: string } = {}) =>
  render(await TableroPage({ searchParams: Promise.resolve(sp) }));

beforeEach(() => {
  vi.mocked(requireSalesCompany).mockReset().mockResolvedValue({ working: { company } } as never);
  vi.mocked(companyProjects).mockReset().mockResolvedValue([{ id: 'p1', name: 'A', slug: 'a', published: true }]);
  vi.mocked(loadTablero).mockReset().mockResolvedValue({ range: '30' } as never);
});
afterEach(cleanup);

describe('TableroPage', () => {
  it('403: muestra el mensaje y no carga datos', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({}, { status: 403 }) } as never);
    await render_();
    expect(screen.getByRole('alert').textContent).toBe('Esto es para administradores y gestores de la empresa.');
    expect(loadTablero).not.toHaveBeenCalled();
  });

  it('loadTablero tira: la vista recibe initialError', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadTablero).mockRejectedValue(new Error('boom'));
    await render_();
    const v = screen.getByTestId('view');
    expect(v.dataset.error).toBe('No se pudo cargar el tablero.');
    expect(v.dataset.data).toBe('no');
    spy.mockRestore();
  });

  it('?project= de otra empresa: una sola carga con project null y initialProject vacío', async () => {
    await render_({ project: 'ajeno' });
    expect(loadTablero).toHaveBeenCalledTimes(1);
    expect(loadTablero).toHaveBeenCalledWith(company, { range: '30', project: null });
    expect(screen.getByTestId('view').dataset.project).toBe('');
  });

  it('?project= propio: se pasa a la carga y a la vista', async () => {
    await render_({ project: 'p1', range: '7' });
    expect(loadTablero).toHaveBeenCalledWith(company, { range: '7', project: 'p1' });
    expect(screen.getByTestId('view').dataset.project).toBe('p1');
  });
});

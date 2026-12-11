// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn() }));
vi.mock('@/lib/company/visitas-data', () => ({ loadVisitas: vi.fn(), loadSinVisita: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn(() => { throw new Error('NEXT_REDIRECT'); }) }));
const viewProps = vi.fn();
vi.mock('./VisitasView', () => ({
  default: (p: Record<string, unknown>) => { viewProps(p); return <div data-testid="view" />; },
}));

import { requireSalesCompany } from '@/lib/company/server';
import { loadSinVisita, loadVisitas } from '@/lib/company/visitas-data';
import { redirect } from 'next/navigation';
import VisitasPage from './page';

// Jueves 10/12/2026 a las 12:00 en Argentina: la semana va del lunes 7 al domingo 13.
const NOW = new Date('2026-12-10T15:00:00Z');
const company = { id: 'c1', name: 'Acme' };
const DATA = { visits: [], projects: [{ id: 'p1', name: 'Torre I' }] };
const render_ = async (sp: Record<string, string | string[] | undefined> = {}) =>
  render(await VisitasPage({ searchParams: Promise.resolve(sp) }));
const props = () => viewProps.mock.calls.at(-1)![0] as Record<string, unknown>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  viewProps.mockReset();
  vi.mocked(requireSalesCompany).mockReset().mockResolvedValue({ working: { company } } as never);
  vi.mocked(loadVisitas).mockReset().mockResolvedValue(DATA);
  vi.mocked(loadSinVisita).mockReset().mockResolvedValue({ leads: [] });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('VisitasPage', () => {
  it('401: va al login', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({}, { status: 401 }) } as never);
    await expect(render_()).rejects.toThrow('NEXT_REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/admin/login');
  });

  it('403: muestra el mensaje de hoy y no carga datos', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({}, { status: 403 }) } as never);
    await render_();
    expect(screen.getByRole('heading', { name: 'Visitas' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Esto es para administradores y gestores de la empresa.');
    expect(loadVisitas).not.toHaveBeenCalled();
    expect(loadSinVisita).not.toHaveBeenCalled();
  });

  it('por defecto: la semana de hoy (hora Argentina) y las consultas sin visita, en paralelo', async () => {
    let resolveVisits!: (v: typeof DATA) => void;
    vi.mocked(loadVisitas).mockReturnValue(new Promise((r) => { resolveVisits = r; }));
    const page = VisitasPage({ searchParams: Promise.resolve({}) });
    await vi.waitFor(() => expect(loadVisitas).toHaveBeenCalled());
    expect(loadSinVisita).toHaveBeenCalledWith(company);
    resolveVisits(DATA);
    render(await page);
    expect(loadVisitas).toHaveBeenCalledWith(company, { when: null, desde: '2026-12-07', hasta: '2026-12-13', project: null });
    expect(props()).toMatchObject({ initialData: DATA, initialError: null, initialNoVisit: [], initialQuery: 'desde=2026-12-07&hasta=2026-12-13' });
    // La hora con la que se armó (y con la que la vista calcula "hoy" al hidratar).
    expect(props().renderedAt).toBeGreaterThanOrEqual(NOW.getTime());
    expect(props().renderedAt).toBeLessThanOrEqual(Date.now());
  });

  it('?semana= válida: esa semana; inválida: la de hoy', async () => {
    await render_({ semana: '2026-12-17' });
    expect(loadVisitas).toHaveBeenLastCalledWith(company, expect.objectContaining({ desde: '2026-12-14', hasta: '2026-12-20' }));
    await render_({ semana: 'cualquiera' });
    expect(loadVisitas).toHaveBeenLastCalledWith(company, expect.objectContaining({ desde: '2026-12-07', hasta: '2026-12-13' }));
  });

  it('?vista=lista: las próximas', async () => {
    await render_({ vista: 'lista', semana: '2026-12-17' });
    expect(loadVisitas).toHaveBeenCalledWith(company, { when: 'proximas', desde: null, hasta: null, project: null });
    expect(props().initialQuery).toBe('when=proximas');
  });

  it('modo soporte: carga con la empresa atendida', async () => {
    const supported = { id: 'c-soporte', name: 'Atendida' };
    vi.mocked(requireSalesCompany).mockResolvedValue({ working: { company: supported, support: { id: 's1' } } } as never);
    await render_();
    expect(loadVisitas).toHaveBeenCalledWith(supported, expect.anything());
    expect(loadSinVisita).toHaveBeenCalledWith(supported);
  });

  it('la agenda falla: la vista recibe initialError con el texto de hoy', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadVisitas).mockRejectedValue(new Error('boom'));
    await render_();
    expect(props()).toMatchObject({ initialData: null, initialError: 'No se pudieron cargar las visitas.' });
    spy.mockRestore();
  });

  it('"sin visita" falla: la agenda igual llega y la vista lo pide sola (initialNoVisit null)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadSinVisita).mockRejectedValue(new Error('boom'));
    await render_();
    expect(props()).toMatchObject({ initialData: DATA, initialError: null, initialNoVisit: null });
    spy.mockRestore();
  });
});

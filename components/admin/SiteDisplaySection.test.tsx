// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const toast = vi.fn();
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toast }));

import SiteDisplaySection from './SiteDisplaySection';

type Data = Record<string, unknown>;
const base = (over: Data = {}): Data => ({
  siteDisplay: null,
  resolved: { projectTour: true, combinedPlan: null, unitsList: true, plansBuildingId: 'b1' },
  status: { offered: false, missingImage: true, unplaced: [] },
  buildingLabel: 'Torre',
  hasPlan: true,
  ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;
const patches = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH').map(([, init]) => JSON.parse(init.body));

function mount(data: Data = base(), patchOk = true) {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return new Response('{}', { status: patchOk ? 200 : 500 });
    return new Response(JSON.stringify(data), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return render(<SiteDisplaySection activeProjectId="p1" />);
}

describe('SiteDisplaySection', () => {
  beforeEach(() => toast.mockReset());
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('en un edificio no muestra «Plano de unidades»', async () => {
    mount();
    expect(await screen.findByText('Cómo se muestra el sitio')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Recorrido del proyecto' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByText('Plano de unidades')).toBeNull();
    expect(fetchMock.mock.calls[0][0]).toContain('/api/admin/project/site-display');
  });

  it('en un dúplex muestra las dos opciones del plano y guarda solo unitsPlan', async () => {
    mount(base({
      resolved: { projectTour: false, combinedPlan: null, unitsList: true, plansBuildingId: 'b1' },
      status: { offered: true, missingImage: false, unplaced: [] },
      buildingLabel: 'Dúplex',
    }));
    expect(await screen.findByText('Plano de unidades')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Recorrido del proyecto' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('radiogroup', { name: 'Plano de unidades' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Una imagen por dúplex/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Todas en una imagen/ }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ siteDisplay: { unitsPlan: 'combined' } });
  });

  it('apagar el listado manda solo { siteDisplay: { unitsList: false } }', async () => {
    mount();
    fireEvent.click(await screen.findByRole('switch', { name: 'Listado de unidades' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ siteDisplay: { unitsList: false } });
    expect(screen.getByRole('switch', { name: 'Listado de unidades' }).getAttribute('aria-checked')).toBe('false');
  });

  it('las transiciones del 360 arrancan prendidas y apagarlas manda { siteDisplay: { tourTransitions: false } }', async () => {
    mount(base({ resolved: { projectTour: true, combinedPlan: null, unitsList: true, plansBuildingId: 'b1', tourTransitions: true } }));
    const sw = await screen.findByRole('switch', { name: 'Transiciones animadas en el 360°' });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ siteDisplay: { tourTransitions: false } });
    expect(screen.getByRole('switch', { name: 'Transiciones animadas en el 360°' }).getAttribute('aria-checked')).toBe('false');
  });

  it('guardadas apagadas, el interruptor de transiciones arranca apagado', async () => {
    mount(base({ resolved: { projectTour: true, combinedPlan: null, unitsList: true, plansBuildingId: 'b1', tourTransitions: false } }));
    expect((await screen.findByRole('switch', { name: 'Transiciones animadas en el 360°' })).getAttribute('aria-checked')).toBe('false');
  });

  it('sin plano el interruptor del listado está deshabilitado con su aviso', async () => {
    mount(base({ hasPlan: false, resolved: { projectTour: true, combinedPlan: null, unitsList: true, plansBuildingId: null } }));
    const sw = await screen.findByRole('switch', { name: 'Listado de unidades' });
    expect((sw as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Hace falta un plano cargado para poder apagarlo.')).toBeTruthy();
  });

  it('combined incompleto muestra los códigos que faltan', async () => {
    mount(base({
      siteDisplay: { unitsPlan: 'combined' },
      status: { offered: true, missingImage: false, unplaced: [{ dbId: 'u2', code: 'Modelo A', buildingName: 'Dúplex 2' }, { dbId: 'u3', code: 'B', buildingName: 'Dúplex 1' }] },
      buildingLabel: 'Dúplex',
    }));
    expect(await screen.findByText(/Faltan ubicar: Modelo A \(Dúplex 2\), B \(Dúplex 1\)\./)).toBeTruthy();
    expect(screen.getByText('Mientras tanto el sitio muestra una imagen por dúplex.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Cargar imagen y ubicar unidades' }).getAttribute('href')).toBe('/admin/edificios/plano-conjunto');
  });

  it('combined sin imagen muestra «Falta la imagen compartida.»', async () => {
    mount(base({
      siteDisplay: { unitsPlan: 'combined' },
      status: { offered: true, missingImage: true, unplaced: [] },
      buildingLabel: 'Dúplex',
    }));
    expect(await screen.findByText('Falta la imagen compartida.')).toBeTruthy();
  });

  it('si el guardado falla vuelve atrás y avisa', async () => {
    mount(base(), false);
    fireEvent.click(await screen.findByRole('switch', { name: 'Listado de unidades' }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][1]).toBe('error');
    expect(screen.getByRole('switch', { name: 'Listado de unidades' }).getAttribute('aria-checked')).toBe('true');
  });

  it('A falla, B y C salen: la pantalla queda como el último guardado que salió bien', async () => {
    let n = 0;
    fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return new Response('{}', { status: ++n === 1 ? 500 : 200 });
      return new Response(JSON.stringify(base()), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<SiteDisplaySection activeProjectId="p1" />);
    const sw = () => screen.getByRole('switch', { name: 'Listado de unidades' });
    await screen.findByRole('switch', { name: 'Listado de unidades' });
    fireEvent.click(sw()); // A: false (falla)
    fireEvent.click(sw()); // B: true
    fireEvent.click(sw()); // C: false
    await waitFor(() => expect(patches()).toHaveLength(3));
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(patches().map(p => p.siteDisplay.unitsList)).toEqual([false, true, false]);
    expect(sw().getAttribute('aria-checked')).toBe('false');
  });
});

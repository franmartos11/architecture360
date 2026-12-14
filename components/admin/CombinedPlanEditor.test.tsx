// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import ToastProvider from '@/components/ui/ToastProvider';
import ConfirmProvider from '@/components/ui/ConfirmProvider';
import MotionProvider from '@/components/ui/MotionProvider';

// El canvas real necesita medidas del navegador: acá un botón que dibuja y completa la forma activa.
vi.mock('@/components/admin/PolygonCanvas', () => ({
  default: ({ activeId, shapes, onPointsChange, onComplete, onPinPlace }: { activeId: string | null; shapes: { id: string; points: unknown[] }[]; onPointsChange: (id: string, p: { x: number; y: number }[]) => void; onComplete?: (id: string) => void; onPinPlace?: (p: { x: number; y: number }) => void }) => (
    <div>
      <span data-testid="shape-points">{JSON.stringify(Object.fromEntries(shapes.map(s => [s.id, s.points.length])))}</span>
      <button type="button" onClick={() => {
        onPointsChange(activeId!, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]);
        onComplete?.(activeId!);
      }}>dibujar-forma</button>
      <button type="button" onClick={() => onPointsChange(activeId!, [])}>deshacer-todo</button>
      <button type="button" onClick={() => onPinPlace?.({ x: 77, y: 88 })}>poner-pin</button>
    </div>
  ),
}));
vi.mock('@/components/admin/ImageUploader', () => ({ default: () => <div>uploader</div> }));
import CombinedPlanEditor from './CombinedPlanEditor';

beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});
afterEach(() => cleanup());

const sq = (o: number) => [{ x: o, y: o }, { x: o + 10, y: o }, { x: o + 10, y: o + 10 }, { x: o, y: o + 10 }];
const payload = (combinedPlan?: unknown) => ({
  siteDisplay: combinedPlan ? { combinedPlan } : null,
  units: [
    { dbId: 'u1', code: 'Modelo A', buildingId: 'b1', buildingName: 'Dúplex 1', polygon: sq(0), dot: { x: 5, y: 5 } },
    { dbId: 'u2', code: 'Modelo B', buildingId: 'b1', buildingName: 'Dúplex 1', polygon: sq(20) },
    { dbId: 'u3', code: 'Modelo A', buildingId: 'b2', buildingName: 'Dúplex 2' },
    { dbId: 'u4', code: 'Modelo B', buildingId: 'b2', buildingName: 'Dúplex 2' },
  ],
  sourceImages: [{ url: 'https://a.com/d1.jpg', label: 'Dúplex 1', buildingId: 'b1' }, { url: 'https://a.com/aerea.jpg', label: 'Vista Norte' }],
});

function setup(combinedPlan?: unknown, failPatches: number[] = [], failBody: unknown = {}) {
  const patches: unknown[] = [];
  global.fetch = vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      patches.push(JSON.parse(String(init.body)));
      if (failPatches.includes(patches.length)) return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve(failBody) });
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve(payload(combinedPlan)) });
  }) as never;
  render(<MotionProvider><ToastProvider><ConfirmProvider><CombinedPlanEditor activeProjectId="p1" /></ConfirmProvider></ToastProvider></MotionProvider>);
  return patches;
}

describe('CombinedPlanEditor', () => {
  it('elegir el plano de Dúplex 1 ubica sus dos unidades y deja «Sin ubicar» las de Dúplex 2', async () => {
    const patches = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Dúplex 1' }));
    await waitFor(() => expect(screen.getAllByText('Ubicada')).toHaveLength(2));
    expect(screen.getAllByText('Sin ubicar')).toHaveLength(2);
    await waitFor(() => expect(patches).toHaveLength(1));
    const plan = (patches[0] as { siteDisplay: { combinedPlan: { imageUrl: string; units: Record<string, unknown> } } }).siteDisplay.combinedPlan;
    expect(plan.imageUrl).toBe('https://a.com/d1.jpg');
    expect(Object.keys(plan.units).sort()).toEqual(['u1', 'u2']);
  });

  it('guardar manda combinedPlan con la unidad nueva y las anteriores', async () => {
    const patches = setup({ imageUrl: 'https://a.com/d1.jpg', units: { u1: { polygon: sq(0), x: 5, y: 5 } } });
    await screen.findByText('Ubicada');
    fireEvent.click(screen.getByRole('button', { name: /Modelo A.*Dúplex 2|Dúplex 2.*Modelo A/ }));
    fireEvent.click(screen.getByRole('button', { name: 'dibujar-forma' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    const plan = (patches[0] as { siteDisplay: { combinedPlan: { units: Record<string, { x: number; y: number; polygon: unknown[] }> } } }).siteDisplay.combinedPlan;
    expect(Object.keys(plan.units).sort()).toEqual(['u1', 'u3']);
    expect(plan.units.u3.polygon).toHaveLength(4);
    expect(plan.units.u3).toMatchObject({ x: 5, y: 5 });
  });

  const placedPlan = { imageUrl: 'https://a.com/d1.jpg', units: { u1: { polygon: sq(0), x: 5, y: 5 } } };
  const pickModeloADuplex2 = () => fireEvent.click(screen.getByRole('button', { name: /Modelo A · Dúplex 2/ }));

  it('un guardado que falla, sin cambios después, vuelve la unidad a «Sin ubicar»', async () => {
    const patches = setup(placedPlan, [1]);
    await screen.findByText('Ubicada');
    pickModeloADuplex2();
    fireEvent.click(screen.getByRole('button', { name: 'dibujar-forma' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    await waitFor(() => expect(screen.getAllByText('Ubicada')).toHaveLength(1));
    expect(screen.getAllByText('Sin ubicar')).toHaveLength(3);
  });

  it('un fallo seguido de un guardado nuevo que anda conserva el estado nuevo', async () => {
    const patches = setup(placedPlan, [1]);
    await screen.findByText('Ubicada');
    pickModeloADuplex2();
    fireEvent.click(screen.getByRole('button', { name: 'dibujar-forma' }));
    fireEvent.click(screen.getByRole('button', { name: /Modelo B · Dúplex 2/ }));
    fireEvent.click(screen.getByRole('button', { name: 'dibujar-forma' }));
    await waitFor(() => expect(patches).toHaveLength(2));
    await waitFor(() => expect(screen.getAllByText('Ubicada')).toHaveLength(3));
  });

  it('deshacer hasta vaciar después de guardar deja la forma guardada y la pastilla sigue guardando', async () => {
    const patches = setup(placedPlan);
    await screen.findByText('Ubicada');
    fireEvent.click(screen.getByRole('button', { name: 'deshacer-todo' }));
    expect(screen.getByTestId('shape-points').textContent).toContain('"u1":4');
    fireEvent.click(screen.getByRole('button', { name: 'poner-pin' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    const plan = (patches[0] as { siteDisplay: { combinedPlan: { units: Record<string, { x: number; y: number }> } } }).siteDisplay.combinedPlan;
    expect(plan.units.u1).toMatchObject({ x: 77, y: 88 });
  });

  it('rehacer la forma de una unidad ubicada conserva su pastilla guardada', async () => {
    const patches = setup({ imageUrl: 'https://a.com/d1.jpg', units: { u1: { polygon: sq(0), x: 50, y: 60 } } });
    await screen.findByText('Ubicada');
    fireEvent.click(screen.getByRole('button', { name: 'dibujar-forma' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    const plan = (patches[0] as { siteDisplay: { combinedPlan: { units: Record<string, { x: number; y: number }> } } }).siteDisplay.combinedPlan;
    expect(plan.units.u1).toMatchObject({ x: 50, y: 60 });
  });

  it('un 400 muestra el mensaje del servidor en el aviso', async () => {
    setup(placedPlan, [1], { error: 'Plano inválido: demasiados puntos' });
    await screen.findByText('Ubicada');
    pickModeloADuplex2();
    fireEvent.click(screen.getByRole('button', { name: 'dibujar-forma' }));
    expect(await screen.findByText(/Plano inválido: demasiados puntos/)).toBeTruthy();
  });
});

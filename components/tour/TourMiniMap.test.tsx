// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import TourMiniMap from './TourMiniMap';
import { buildMiniMap } from '@/lib/tour-minimap';
import type { Room, TourData, UnitLevel } from '@/types';

const square = (x: number, y: number) => [{ x, y }, { x: x + 20, y }, { x: x + 20, y: y + 20 }, { x, y: y + 20 }];
const rooms: Room[] = [
  { id: 'living', name: 'Living comedor', polygon: square(0, 0), tourNodeId: 'living' },
  { id: 'cocina', name: 'Cocina', polygon: square(50, 50), tourNodeId: 'cocina' },
];
const levels: UnitLevel[] = [
  { id: 'piso-1', label: 'Planta alta', planImage: 'https://a.com/pa.png', rooms: [{ id: 'hab', name: 'Habitación', polygon: square(10, 10), tourNodeId: 'hab' }] },
];
const tour: TourData = {
  initialNodeId: 'living',
  nodes: [
    { id: 'living', name: 'Living', imageUrl: 'https://a.com/1.jpg', viewLabel: 'Mesa', planPoint: { x: 10, y: 10, heading: 0 } },
    { id: 'living-v2', name: 'Living · Sillón', imageUrl: 'https://a.com/2.jpg', roomId: 'living', viewLabel: 'Sillón', planPoint: { x: 4, y: 4 } },
    { id: 'cocina', name: 'Cocina', imageUrl: 'https://a.com/3.jpg' },
    { id: 'hab', name: 'Habitación', imageUrl: 'https://a.com/4.jpg' },
  ],
};
const noYaw = (listener: (yaw: number) => void) => { listener(0); return () => {}; };
const model = buildMiniMap({ roomPlanImage: 'https://a.com/pb.png', rooms, levels }, tour, { base: 'Planta baja', baseShort: 'PB' })!;

describe('TourMiniMap', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(cleanup);

  it('muestra la planta, el ambiente y la vista actual', () => {
    render(<TourMiniMap model={model} currentNodeId="living" onGo={() => {}} subscribeYaw={noYaw} />);
    expect(screen.getByRole('region', { name: 'Plano de ubicación' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Planta baja' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Living comedor')).toBeTruthy();
    expect(screen.getByText('Vista 1 de 2 · Mesa')).toBeTruthy();
    // La vista actual tiene dirección cargada: se dibuja el cono.
    expect(document.body.querySelector('path[d^="M36 36"]')).toBeTruthy();
  });

  it('sin dirección calibrada igual muestra hacia dónde mirás, girando con la cámara', () => {
    const yaw90 = (listener: (yaw: number) => void) => { listener(Math.PI / 2); return () => {}; };
    render(<TourMiniMap model={model} currentNodeId="cocina" onGo={() => {}} subscribeYaw={yaw90} />);
    const cone = document.body.querySelector('path[d^="M36 36"]')!.closest('svg')!;
    expect(cone.style.transform).toBe('rotate(90deg)');
  });

  it('tocar un ambiente o un punto navega a esa vista', () => {
    const onGo = vi.fn();
    render(<TourMiniMap model={model} currentNodeId="living" onGo={onGo} subscribeYaw={noYaw} />);
    fireEvent.click(document.body.querySelector('[data-room="cocina"]')!);
    expect(onGo).toHaveBeenLastCalledWith('cocina');
    fireEvent.click(screen.getByRole('button', { name: 'Ir a Cocina' }));
    expect(onGo).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Ir a Living comedor · Sillón' }));
    expect(onGo).toHaveBeenLastCalledWith('living-v2');
  });

  it('cambia de planta con el selector y sigue a la vista actual', () => {
    const { rerender } = render(<TourMiniMap model={model} currentNodeId="living" onGo={() => {}} subscribeYaw={noYaw} />);
    fireEvent.click(screen.getByRole('button', { name: 'Planta alta' }));
    expect(screen.getByRole('button', { name: 'Ir a Habitación' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ir a Cocina' })).toBeNull();
    rerender(<TourMiniMap model={model} currentNodeId="cocina" onGo={() => {}} subscribeYaw={noYaw} />);
    expect(screen.getByRole('button', { name: 'Planta baja' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('se minimiza a una pastilla, y en escritorio vuelve a arrancar abierto', () => {
    const { unmount } = render(<TourMiniMap model={model} currentNodeId="hab" onGo={() => {}} subscribeYaw={noYaw} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar plano' }));
    const pill = screen.getByRole('button', { name: 'Mostrar plano' });
    expect(pill.textContent).toContain('Habitación · PA');
    unmount();
    render(<TourMiniMap model={model} currentNodeId="hab" onGo={() => {}} subscribeYaw={noYaw} />);
    expect(screen.getByRole('region', { name: 'Plano de ubicación' })).toBeTruthy();
  });

  it('en vidrio, si la vista actual no está en el plano, lo dice arriba del plano (no muestra otro lugar como si fuera acá)', () => {
    const { rerender } = render(<TourMiniMap model={model} currentNodeId="suelta" variant="glass" onGo={() => {}} subscribeYaw={noYaw} />);
    expect(screen.getByText('Esta vista todavía no está ubicada en el plano')).toBeTruthy();
    rerender(<TourMiniMap model={model} currentNodeId="living" variant="glass" onGo={() => {}} subscribeYaw={noYaw} />);
    expect(screen.queryByText('Esta vista todavía no está ubicada en el plano')).toBeNull();
  });

  it('en el celular arranca minimizado', () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q })) as unknown as typeof window.matchMedia;
    render(<TourMiniMap model={model} currentNodeId="living" onGo={() => {}} subscribeYaw={noYaw} />);
    expect(screen.getByRole('button', { name: 'Mostrar plano' })).toBeTruthy();
    // @ts-expect-error limpiar el stub
    delete window.matchMedia;
  });
});

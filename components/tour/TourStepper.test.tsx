// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import TourStepper from './TourStepper';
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
    { id: 'living', name: 'Living', imageUrl: 'https://a.com/1.jpg', viewLabel: 'Mesa' },
    { id: 'living-v2', name: 'Living · Sillón', imageUrl: 'https://a.com/2.jpg', roomId: 'living', viewLabel: 'Sillón' },
    { id: 'cocina', name: 'Cocina', imageUrl: 'https://a.com/3.jpg' },
    { id: 'hab', name: 'Habitación', imageUrl: 'https://a.com/4.jpg' },
    { id: 'terraza', name: 'Terraza', imageUrl: 'https://a.com/5.jpg' },
  ],
};
const model = buildMiniMap({ roomPlanImage: 'https://a.com/pb.png', rooms, levels }, tour, { base: 'Planta baja', baseShort: 'PB' })!;

describe('TourStepper', () => {
  afterEach(cleanup);

  it('muestra el ambiente, la planta y el número de vista', () => {
    render(<TourStepper model={model} nodes={tour.nodes} currentNodeId="living-v2" onGo={() => {}} />);
    expect(screen.getByRole('group', { name: 'Recorrido' })).toBeTruthy();
    expect(screen.getByText('Living comedor')).toBeTruthy();
    expect(screen.getByText('Planta baja · Vista 2 de 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Living comedor · Sillón' }).getAttribute('aria-current')).toBe('location');
    expect(screen.getByText('PA')).toBeTruthy();
  });

  it('las flechas recorren en orden de plano, dan la vuelta e incluyen las vistas sueltas', () => {
    const onGo = vi.fn();
    const { rerender } = render(<TourStepper model={model} nodes={tour.nodes} currentNodeId="hab" onGo={onGo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente: Terraza' }));
    expect(onGo).toHaveBeenLastCalledWith('terraza');
    rerender(<TourStepper model={model} nodes={tour.nodes} currentNodeId="living" onGo={onGo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Anterior: Terraza' }));
    expect(onGo).toHaveBeenLastCalledWith('terraza');
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente: Living comedor · Sillón' }));
    expect(onGo).toHaveBeenLastCalledWith('living-v2');
  });

  it('tocar un punto va a esa vista', () => {
    const onGo = vi.fn();
    render(<TourStepper model={model} nodes={tour.nodes} currentNodeId="living" onGo={onGo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Habitación' }));
    expect(onGo).toHaveBeenLastCalledWith('hab');
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('next/dynamic', () => ({ default: () => () => <div data-testid="pano" /> }));

import TourNodePlacer, { type PlacerView } from './TourNodePlacer';

const views: PlacerView[] = [
  { nodeId: 'living', title: 'Living · Mesa', imageUrl: 'https://a.com/1.jpg', planPoint: { x: 20, y: 30, heading: 90 } },
  { nodeId: 'cocina', title: 'Cocina', imageUrl: 'https://a.com/2.jpg' },
];

const stubPlanBox = () => {
  const img = screen.getByAltText('Plano de ambientes');
  img.getBoundingClientRect = () => ({ left: 100, top: 50, width: 200, height: 400, right: 300, bottom: 450, x: 100, y: 50, toJSON: () => ({}) });
  return img;
};

describe('TourNodePlacer', () => {
  afterEach(cleanup);

  it('arranca por la primera vista sin ubicar y la ubica donde se toca el plano', () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(<TourNodePlacer planImage="https://a.com/p.png" rooms={[]} views={views} onSave={onSave} />);
    expect(screen.getByRole('button', { name: /Cocina/, pressed: true })).toBeTruthy();
    expect(screen.getByText('1/2 ubicadas')).toBeTruthy();
    const img = stubPlanBox();
    fireEvent.click(img, { clientX: 150, clientY: 250 });
    expect(onSave).toHaveBeenCalledWith('cocina', { x: 25, y: 50 });
  });

  it('al mover una vista ya orientada conserva su dirección', () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(<TourNodePlacer planImage="https://a.com/p.png" rooms={[]} views={views} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: /Living · Mesa/, pressed: false }));
    const img = stubPlanBox();
    fireEvent.click(img, { clientX: 300, clientY: 450 });
    expect(onSave).toHaveBeenCalledWith('living', { x: 100, y: 100, heading: 90 });
  });

  it('varios giros seguidos se guardan una sola vez, con el giro final', () => {
    vi.useFakeTimers();
    try {
      const onSave = vi.fn().mockResolvedValue(true);
      render(<TourNodePlacer planImage="https://a.com/p.png" rooms={[]} views={views} onSave={onSave} />);
      fireEvent.click(screen.getByRole('button', { name: /Living · Mesa/, pressed: false }));
      fireEvent.click(screen.getByRole('button', { name: 'Girar 15° a la izquierda' }));
      fireEvent.click(screen.getByRole('button', { name: 'Girar 15° a la izquierda' }));
      expect(onSave).not.toHaveBeenCalled();
      vi.advanceTimersByTime(600);
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenLastCalledWith('living', { x: 20, y: 30, heading: 60 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('"Quitar del plano" la borra y descarta un giro pendiente', () => {
    vi.useFakeTimers();
    try {
      const onSave = vi.fn().mockResolvedValue(true);
      render(<TourNodePlacer planImage="https://a.com/p.png" rooms={[]} views={views} onSave={onSave} />);
      fireEvent.click(screen.getByRole('button', { name: /Living · Mesa/, pressed: false }));
      fireEvent.click(screen.getByRole('button', { name: 'Girar 15° a la derecha' }));
      fireEvent.click(screen.getByRole('button', { name: 'Quitar del plano' }));
      vi.advanceTimersByTime(1000);
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenLastCalledWith('living', undefined);
    } finally {
      vi.useRealTimers();
    }
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('next/dynamic', () => ({ default: () => () => <div data-testid="pano" /> }));

import { useViewAim, type PlacerView } from './useViewAim';
import PlanViewsLayer from './PlanViewsLayer';
import ViewAimPanel from './ViewAimPanel';

const views: PlacerView[] = [
  { nodeId: 'living', title: 'Living · Mesa', imageUrl: 'https://a.com/1.jpg', planPoint: { x: 20, y: 30, heading: 90 } },
  { nodeId: 'cocina', title: 'Cocina', imageUrl: 'https://a.com/2.jpg' },
];

// El editor elige la vista desde el panel del ambiente; acá, con botones.
function Harness({ onSave, start }: { onSave: (id: string, p: unknown) => Promise<boolean>; start: string }) {
  const [selectedId, setSelectedId] = useState<string | null>(start);
  const selected = views.find(v => v.nodeId === selectedId) ?? null;
  const aim = useViewAim(selected, onSave as never);
  return (
    <>
      {views.map(v => (
        <button key={v.nodeId} type="button" aria-pressed={v.nodeId === selectedId} onClick={() => setSelectedId(v.nodeId)}>{v.title}</button>
      ))}
      <PlanViewsLayer planImage="https://a.com/p.png" rooms={[]} views={views} selectedId={selectedId} aim={aim} onSelect={setSelectedId} />
      {selected && <ViewAimPanel view={selected} aim={aim} />}
    </>
  );
}

const stubPlanBox = () => {
  const img = screen.getByAltText('Plano de ambientes');
  img.getBoundingClientRect = () => ({ left: 100, top: 50, width: 200, height: 400, right: 300, bottom: 450, x: 100, y: 50, toJSON: () => ({}) });
  return img;
};

describe('ubicar y orientar una vista en el plano', () => {
  afterEach(cleanup);

  it('una vista sin ubicar pide tocar el plano y se ubica donde se toca', () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(<Harness onSave={onSave} start="cocina" />);
    expect(screen.getByText('Tocá el plano donde se sacó esta panorámica.')).toBeTruthy();
    fireEvent.click(stubPlanBox(), { clientX: 150, clientY: 250 });
    expect(onSave).toHaveBeenCalledWith('cocina', { x: 25, y: 50 });
  });

  it('al mover una vista ya orientada conserva su dirección', () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(<Harness onSave={onSave} start="living" />);
    fireEvent.click(stubPlanBox(), { clientX: 300, clientY: 450 });
    expect(onSave).toHaveBeenCalledWith('living', { x: 100, y: 100, heading: 90 });
  });

  it('varios giros seguidos se guardan una sola vez, con el giro final', () => {
    vi.useFakeTimers();
    try {
      const onSave = vi.fn().mockResolvedValue(true);
      render(<Harness onSave={onSave} start="living" />);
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
      render(<Harness onSave={onSave} start="living" />);
      fireEvent.click(screen.getByRole('button', { name: 'Girar 15° a la derecha' }));
      fireEvent.click(screen.getByRole('button', { name: 'Quitar del plano' }));
      vi.advanceTimersByTime(1000);
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenLastCalledWith('living', undefined);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cambiar de vista con un giro pendiente lo guarda en la vista anterior', () => {
    vi.useFakeTimers();
    try {
      const onSave = vi.fn().mockResolvedValue(true);
      render(<Harness onSave={onSave} start="living" />);
      fireEvent.click(screen.getByRole('button', { name: 'Girar 15° a la derecha' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cocina', pressed: false }));
      // Se guarda al toque: si después se ubica la otra, el giro no se pierde.
      expect(onSave).toHaveBeenCalledWith('living', { x: 20, y: 30, heading: 105 });
      fireEvent.click(stubPlanBox(), { clientX: 150, clientY: 250 });
      vi.advanceTimersByTime(1000);
      expect(onSave).toHaveBeenCalledTimes(2);
      expect(onSave).toHaveBeenLastCalledWith('cocina', { x: 25, y: 50 });
    } finally {
      vi.useRealTimers();
    }
  });
});

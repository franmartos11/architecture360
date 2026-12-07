// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import PolygonCanvas, { type PolygonShape } from './PolygonCanvas';

const shapes: PolygonShape[] = [
  { id: 'living', label: 'Living', color: '#111', points: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }] },
  { id: 'cocina', label: 'Cocina', color: '#222', points: [{ x: 50, y: 50 }, { x: 90, y: 50 }, { x: 90, y: 90 }] },
];

const polygonOf = (container: HTMLElement, i: number) => container.querySelectorAll('polygon')[i];

describe('PolygonCanvas — elegir una forma tocándola', () => {
  afterEach(cleanup);

  it('con onShapeSelect, tocar otra forma la elige y no le suma un punto a la activa', () => {
    const onShapeSelect = vi.fn();
    const onPointsChange = vi.fn();
    const { container } = render(<PolygonCanvas imageUrl="p.png" shapes={shapes} activeId="living" mode="point" onPointsChange={onPointsChange} onShapeSelect={onShapeSelect} />);
    fireEvent.mouseDown(polygonOf(container, 1));
    fireEvent.click(polygonOf(container, 1));
    expect(onShapeSelect).toHaveBeenCalledWith('cocina');
    expect(onPointsChange).not.toHaveBeenCalled();
  });

  it('tocar la forma activa sigue dibujando', () => {
    const onShapeSelect = vi.fn();
    const onPointsChange = vi.fn();
    const { container } = render(<PolygonCanvas imageUrl="p.png" shapes={shapes} activeId="living" mode="point" onPointsChange={onPointsChange} onShapeSelect={onShapeSelect} />);
    fireEvent.click(polygonOf(container, 0));
    expect(onShapeSelect).not.toHaveBeenCalled();
    expect(onPointsChange).toHaveBeenCalled();
  });
});

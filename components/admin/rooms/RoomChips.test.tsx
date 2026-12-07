// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import RoomChips from './RoomChips';
import MinimapStatus from './MinimapStatus';
import type { RoomReadiness, MinimapReadiness } from '@/lib/tour-minimap';
import type { Room } from '@/types';

const room = (id: string, name: string): Room => ({ id, name, polygon: [] });
const ready = (roomId: string, o: Partial<RoomReadiness>): RoomReadiness => ({ roomId, name: roomId, hasShape: true, hasView: true, viewsTotal: 1, viewsPlaced: 1, ...o });

describe('RoomChips', () => {
  afterEach(cleanup);
  const items = [
    { room: room('living', 'Living'), color: '#111', readiness: ready('living', {}) },
    { room: room('cocina', 'Cocina'), color: '#222', readiness: ready('cocina', { hasShape: false, hasView: false }) },
    { room: room('bano', 'Baño'), color: '#333', readiness: ready('bano', { hasView: false, viewsTotal: 0, viewsPlaced: 0 }) },
    { room: room('dorm', 'Dormitorio'), color: '#444', readiness: ready('dorm', { viewsTotal: 2, viewsPlaced: 1 }) },
  ];

  it('muestra el estado de cada ambiente, lo primero que falta', () => {
    render(<RoomChips rooms={items} activeId="living" onSelect={() => {}} />);
    expect(screen.getByRole('button', { name: /Living/ }).textContent).toContain('✓');
    expect(screen.getByRole('button', { name: /Cocina/ }).textContent).toContain('sin forma');
    expect(screen.getByRole('button', { name: /Baño/ }).textContent).toContain('sin 360°');
    expect(screen.getByRole('button', { name: /Dormitorio/ }).textContent).toContain('vista sin ubicar');
    expect(screen.getByRole('button', { name: /Living/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('tocar un ambiente lo elige', () => {
    const onSelect = vi.fn();
    render(<RoomChips rooms={items} activeId={null} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: /Cocina/ }));
    expect(onSelect).toHaveBeenCalledWith('cocina');
  });

  it('soltar una panorámica sobre un ambiente la asigna', () => {
    const onDropNode = vi.fn();
    render(<RoomChips rooms={items} activeId={null} onSelect={() => {}} onDropNode={onDropNode} />);
    fireEvent.drop(screen.getByRole('button', { name: /Cocina/ }), { dataTransfer: { getData: (type: string) => (type === 'application/x-tour-node' ? 'z' : ''), types: ['application/x-tour-node'] } });
    expect(onDropNode).toHaveBeenCalledWith('cocina', 'z');
  });
});

describe('MinimapStatus', () => {
  afterEach(cleanup);
  const base: MinimapReadiness = { levels: [], looseCount: 0, ready: true, complete: false, missing: { plan: 0, shape: 1, view: 2 } };

  it('dice qué falta para el minimapa', () => {
    render(<MinimapStatus readiness={base} />);
    expect(screen.getByText('Falta para el minimapa: 1 ambiente sin forma · 2 ambientes sin 360°')).toBeTruthy();
  });

  it('avisa si todavía no se ve en el sitio', () => {
    render(<MinimapStatus readiness={{ ...base, ready: false, missing: { plan: 1, shape: 0, view: 0 } }} />);
    expect(screen.getByText('Falta para el minimapa: 1 plano de planta — todavía no se ve en el sitio')).toBeTruthy();
  });

  it('minimapa listo', () => {
    render(<MinimapStatus readiness={{ ...base, complete: true, missing: { plan: 0, shape: 0, view: 0 } }} />);
    expect(screen.getByText('Minimapa listo')).toBeTruthy();
  });
});

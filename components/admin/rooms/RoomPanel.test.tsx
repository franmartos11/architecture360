// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@/components/admin/ImageUploader', () => ({
  default: ({ label }: { label?: string }) => <div>{label ?? 'uploader'}</div>,
}));
vi.mock('@/components/admin/MultiImageUploader', () => ({ default: () => <div /> }));

import RoomPanel from './RoomPanel';
import type { Room, TourNode } from '@/types';
import type { RoomReadiness } from '@/lib/tour-minimap';

const room: Room = { id: 'living', name: 'Living', polygon: [], tourNodeId: 'p' };
const readiness: RoomReadiness = { roomId: 'living', name: 'Living', hasShape: false, hasView: true, viewsTotal: 2, viewsPlaced: 1 };
const primary: TourNode = { id: 'p', name: 'Living', imageUrl: 'p.jpg', planPoint: { x: 1, y: 1, heading: 0 } };
const extra: TourNode = { id: 'e', name: 'Living · Sillón', imageUrl: 'e.jpg', roomId: 'living', viewLabel: 'Sillón' };

const noop = () => {};
const base = {
  room, color: '#111', readiness, hasPlan: true, pointCount: 0, savingShape: false,
  views: [primary, extra], primaryId: 'p', selectedViewId: null,
  onRename: noop, onDelete: noop, onClearShape: noop, onSaveShape: noop, onPhotos: noop,
  onSelectView: noop, onUploadView: noop, onRenameView: noop, onReplaceViewImage: noop, onDetachView: noop,
};

describe('RoomPanel', () => {
  afterEach(cleanup);

  it('sin vistas ofrece subir la primera y no muestra Quitar', () => {
    render(<RoomPanel {...base} views={[]} primaryId={undefined} />);
    expect(screen.getByText('+ Subir 360°')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Quitar/ })).toBeNull();
  });

  it('cada vista se puede quitar, también la principal', () => {
    const onDetachView = vi.fn();
    render(<RoomPanel {...base} onDetachView={onDetachView} />);
    const quitar = screen.getAllByRole('button', { name: /Quitar vista/ });
    expect(quitar).toHaveLength(2);
    fireEvent.click(quitar[0]);
    expect(onDetachView).toHaveBeenCalledWith(primary);
  });

  it('muestra el estado de cada vista y "Ubicar" la elige', () => {
    const onSelectView = vi.fn();
    render(<RoomPanel {...base} onSelectView={onSelectView} />);
    expect(screen.getByText('Ubicada')).toBeTruthy();
    expect(screen.getByText('Sin ubicar')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Ubicar/ })[1]);
    expect(onSelectView).toHaveBeenCalledWith('e');
  });

  it('cada vista muestra su miniatura', () => {
    render(<RoomPanel {...base} />);
    expect(screen.getByRole('img', { name: 'Miniatura de la vista 1' }).getAttribute('src')).toBe('p.jpg');
    expect(screen.getByRole('img', { name: 'Miniatura de la vista 2' }).getAttribute('src')).toBe('e.jpg');
  });

  it('"Guardar forma" necesita al menos 3 puntos', () => {
    render(<RoomPanel {...base} pointCount={2} />);
    expect((screen.getByRole('button', { name: 'Guardar forma' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('sin plano pide subirlo para delimitar', () => {
    render(<RoomPanel {...base} hasPlan={false} />);
    expect(screen.getByText('Subí el plano de la planta para delimitarlo.')).toBeTruthy();
  });
});

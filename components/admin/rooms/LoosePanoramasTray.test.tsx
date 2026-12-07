// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@/components/admin/ImageUploader', () => ({
  default: ({ onChange, label }: { onChange: (u: string) => void; label?: string }) => (
    <button type="button" onClick={() => onChange('https://a.com/nueva.jpg')}>{label ?? 'subir'}</button>
  ),
}));

import LoosePanoramasTray from './LoosePanoramasTray';
import type { Room, TourNode } from '@/types';

const rooms: Room[] = [{ id: 'cocina', name: 'Cocina', polygon: [] }, { id: 'living', name: 'Living', polygon: [] }];
const z: TourNode = { id: 'z', name: 'Terraza', imageUrl: 'https://a.com/z.jpg' };

describe('LoosePanoramasTray', () => {
  afterEach(cleanup);

  it('asignar una suelta a un ambiente', () => {
    const onAssign = vi.fn();
    render(<LoosePanoramasTray nodes={[z]} rooms={rooms} onAssign={onAssign} onDelete={() => {}} onUpload={() => {}} />);
    expect(screen.getByText('Panorámicas sin ambiente (1)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Asignar Terraza a ambiente'), { target: { value: 'cocina' } });
    expect(onAssign).toHaveBeenCalledWith('z', 'cocina');
  });

  it('borrar una suelta', () => {
    const onDelete = vi.fn();
    render(<LoosePanoramasTray nodes={[z]} rooms={rooms} onAssign={() => {}} onDelete={onDelete} onUpload={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Borrar Terraza' }));
    expect(onDelete).toHaveBeenCalledWith('z');
  });

  it('sin sueltas igual deja subir una 360° sin ambiente', () => {
    const onUpload = vi.fn();
    render(<LoosePanoramasTray nodes={[]} rooms={rooms} onAssign={() => {}} onDelete={() => {}} onUpload={onUpload} />);
    expect(screen.getByText('¿Una 360° sin ambiente?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '+ Subir 360° sin ambiente' }));
    expect(onUpload).toHaveBeenCalledWith('https://a.com/nueva.jpg');
  });
});

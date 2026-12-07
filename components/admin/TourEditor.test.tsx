// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

vi.mock('next/dynamic', () => ({ default: () => () => <div data-testid="pano" /> }));
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => vi.fn(async () => true) }));
vi.mock('./ImageUploader', () => ({ default: () => <input type="file" aria-label="subir imagen" /> }));
vi.mock('./BulkImageUploader', () => ({ default: () => <input type="file" aria-label="subir varias" /> }));

import TourEditor from './TourEditor';
import type { TourData } from '@/types';

const tour: TourData = {
  initialNodeId: 'living',
  nodes: [
    { id: 'living', name: 'Living', imageUrl: 'https://a.com/1.jpg' },
    { id: 'cocina', name: 'Cocina', imageUrl: 'https://a.com/2.jpg' },
  ],
};

describe('TourEditor en pantallas de unidad', () => {
  afterEach(cleanup);

  it('con unitExtrasOnly no deja agregar, reemplazar ni borrar escenas, y muestra el aviso', () => {
    render(<TourEditor initialTourData={tour} onPersist={async () => true} unitExtrasOnly uploadsHint={<p>Las panorámicas se suben en Ambientes</p>} />);
    expect(screen.getByText('Las panorámicas se suben en Ambientes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Borrar escena' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+ Panorámicas 2:1' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reemplazar panorámica' })).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    // Lo del recorrido en sí sigue: escena inicial.
    expect(screen.getByRole('button', { name: /Escena inicial|Marcar como inicial/ })).toBeTruthy();
  });

  it('con unitExtrasOnly y sin escenas muestra solo el aviso', () => {
    render(<TourEditor initialTourData={null} onPersist={async () => true} unitExtrasOnly uploadsHint={<p>Las panorámicas se suben en Ambientes</p>} />);
    expect(screen.getByText('Todavía no hay vistas 360°.')).toBeTruthy();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it('sin unitExtrasOnly deja agregar escenas', () => {
    render(<TourEditor initialTourData={tour} onPersist={async () => true} />);
    expect(screen.getByRole('button', { name: '+ Panorámicas 2:1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Borrar escena' })).toBeTruthy();
  });
});

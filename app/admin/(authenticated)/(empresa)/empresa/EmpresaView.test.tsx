// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => vi.fn() }));
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => vi.fn(async () => true) }));
vi.mock('@/components/admin/QuotaRequestForm', () => ({ default: () => <div data-testid="quota" /> }));

import EmpresaView from './EmpresaView';
import type { EmpresaData } from '@/lib/company/empresa-data';

const data = (name: string): EmpresaData => ({
  company: { id: 'c1', name, status: 'approved', maxProjects: 3, projectCount: 1 },
  role: 'administrador',
  members: [{ userId: 'u1', email: 'a@b.c', displayName: 'Ana', handle: null, avatarImage: null, role: 'administrador', lastSignInAt: null }],
  invitations: [],
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify(data('Nueva'))));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('EmpresaView', () => {
  it('con initialData pinta sin pedir nada al montar', () => {
    render(<EmpresaView initialData={data('Acme')} />);
    expect(screen.getByText('Quién trabaja en Acme y cuánto cupo te queda')).toBeTruthy();
    expect(screen.getByText('Nunca entró')).toBeTruthy();
    expect(screen.getByTestId('quota')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('con initialError muestra el aviso y no pide nada', () => {
    render(<EmpresaView initialData={null} initialError="No se pudo cargar tu empresa. Probá de nuevo en un rato." />);
    expect(screen.getByRole('alert').textContent).toBe('No se pudo cargar tu empresa. Probá de nuevo en un rato.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('después de un cambio vuelve a pedir la ficha', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      new Response(JSON.stringify(init?.method === 'PATCH' ? { ok: true } : data('Nueva'))));
    render(<EmpresaView initialData={data('Acme')} />);
    fireEvent.change(screen.getByLabelText(/Nombre visible/), { target: { value: 'Nueva' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.getByText('Quién trabaja en Nueva y cuánto cupo te queda')).toBeTruthy());
    expect(fetchMock.mock.calls.map((c) => c[1]?.method ?? 'GET')).toEqual(['PATCH', 'GET']);
  });

  it('página vieja (atrás/adelante): vuelve a pedir la ficha una vez al montar', async () => {
    render(<EmpresaView initialData={data('Acme')} renderedAt={Date.now() - 60_000} />);
    await waitFor(() => expect(screen.getByText('Quién trabaja en Nueva y cuánto cupo te queda')).toBeTruthy());
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual(['/api/admin/empresa']);
  });

  it('el último ingreso se cuenta con la hora del servidor', () => {
    const renderedAt = Date.parse('2026-12-10T15:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(renderedAt + 5_000); // en el navegador ya pasaron 5 s
    try {
      const d = data('Acme');
      d.members[0].lastSignInAt = '2026-12-10T12:00:03Z'; // 3 h menos 3 s antes del servidor
      render(<EmpresaView initialData={d} renderedAt={renderedAt} />);
      expect(screen.getAllByText('hace 2 horas').length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

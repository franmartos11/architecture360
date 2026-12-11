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
  reparto: null,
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

  describe('reparto de consultas', () => {
    const U2 = 'u2';
    const conReparto = (reparto: EmpresaData['reparto'], role: EmpresaData['role'] = 'administrador'): EmpresaData => ({
      ...data('Acme'),
      role,
      members: [
        ...data('Acme').members,
        { userId: U2, email: 'b@b.c', displayName: 'Beto', handle: null, avatarImage: null, role: 'gestor', lastSignInAt: null },
        { userId: 'u3', email: 'c@b.c', displayName: 'Ceci', handle: null, avatarImage: null, role: 'editor', lastSignInAt: null },
      ],
      reparto,
    });

    it('administrador: prende el reparto y elige quién recibe (solo administradores y gestores); guarda solo', async () => {
      // Como el servidor: devuelve cómo quedó con lo que se le mandó.
      let estado = { activo: false, reciben: [] as string[] };
      fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
        estado = { ...estado, ...JSON.parse(String(init?.body ?? '{}')) };
        return new Response(JSON.stringify({ ...estado, siguiente: estado.reciben[0] ?? null }));
      });
      render(<EmpresaView initialData={conReparto({ activo: false, reciben: [], siguiente: null })} />);
      const sw = screen.getByRole('switch', { name: 'Repartir automáticamente' }) as HTMLInputElement;
      expect(sw.checked).toBe(false);
      // Ceci es editora: no aparece para recibir.
      expect(screen.queryByRole('checkbox', { name: 'Ceci' })).toBeNull();
      fireEvent.click(sw);
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/empresa/reparto', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ activo: true }) })));
      fireEvent.click(await screen.findByRole('checkbox', { name: /^Beto/ }));
      await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/empresa/reparto', expect.objectContaining({ body: JSON.stringify({ reciben: [U2] }) })));
      expect(await screen.findByText('Le toca')).toBeTruthy();
    });

    it('si no se puede guardar, vuelve como estaba', async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: 'Falta actualizar la base para usar el reparto.' }), { status: 409 }));
      render(<EmpresaView initialData={conReparto({ activo: false, reciben: [], siguiente: null })} />);
      const sw = screen.getByRole('switch', { name: 'Repartir automáticamente' }) as HTMLInputElement;
      fireEvent.click(sw);
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      await waitFor(() => expect((screen.getByRole('switch', { name: 'Repartir automáticamente' }) as HTMLInputElement).checked).toBe(false));
    });

    it('prendido sin nadie que reciba: avisa que llegan sin asignar', () => {
      render(<EmpresaView initialData={conReparto({ activo: true, reciben: [], siguiente: null })} />);
      expect(screen.getByRole('alert').textContent).toContain('llegan sin asignar');
    });

    it('gestor: solo lo ve, sin controles', () => {
      render(<EmpresaView initialData={conReparto({ activo: true, reciben: [U2], siguiente: U2 }, 'gestor')} />);
      expect(screen.queryByRole('switch')).toBeNull();
      expect(screen.getByText('Reciben: Beto. Le toca a Beto.')).toBeTruthy();
    });

    it('sin el reparto en la base: el administrador ve el aviso, el gestor nada', () => {
      const { unmount } = render(<EmpresaView initialData={conReparto(null)} />);
      expect(screen.getByText('Falta actualizar la base para usar el reparto automático.')).toBeTruthy();
      unmount();
      render(<EmpresaView initialData={conReparto(null, 'gestor')} />);
      expect(screen.queryByText('Reparto de consultas')).toBeNull();
    });
  });
});


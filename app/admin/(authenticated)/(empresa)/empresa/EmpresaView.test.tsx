// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const toastMock = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toastMock }));
const confirmMock = vi.hoisted(() => vi.fn<(o: { title: string; message: string }) => Promise<boolean>>(async () => true));
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => confirmMock }));
vi.mock('@/components/admin/QuotaRequestForm', () => ({ default: () => <div data-testid="quota" /> }));

import EmpresaView from './EmpresaView';
import type { EmpresaData } from '@/lib/company/empresa-data';

const data = (name: string): EmpresaData => ({
  company: { id: 'c1', name, status: 'approved', maxProjects: 3, projectCount: 1 },
  role: 'administrador',
  members: [{ userId: 'u1', email: 'a@b.c', displayName: 'Ana', handle: null, avatarImage: null, role: 'administrador', lastSignInAt: null }],
  invitations: [],
  reparto: null,
  cargas: null,
  quotaRequest: null,
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify(data('Nueva'))));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); confirmMock.mockReset().mockResolvedValue(true); });

const ana = data('X').members[0];
const persona = (userId: string, displayName: string, role: EmpresaData['role']) =>
  ({ ...ana, userId, email: `${userId}@b.c`, displayName, role });
const equipo = (over: Partial<EmpresaData> = {}): EmpresaData => ({
  ...data('Acme'),
  members: [ana, persona('u2', 'Beto', 'gestor'), persona('u3', 'Ceci', 'editor')],
  ...over,
});
const llamadas = () => fetchMock.mock.calls.map((c) => [String(c[0]), c[1]?.method ?? 'GET', c[1]?.body ?? null]);

describe('EmpresaView', () => {
  it('con initialData pinta sin pedir nada al montar', () => {
    render(<EmpresaView initialData={data('Acme')} />);
    expect(screen.getByText('Quién trabaja en Acme y cuánto cupo te queda')).toBeTruthy();
    expect(screen.getAllByText('Nunca entró').length).toBeGreaterThan(0);
    expect(screen.getByText('2 disponibles')).toBeTruthy();
    // Con lugar libre el pedido de cupo queda plegado.
    expect(screen.queryByTestId('quota')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pedir más proyectos' }));
    expect(screen.getByTestId('quota')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('cupo: "1 disponible"; lleno o con un pedido en curso, el pedido a la vista', () => {
    const uno = data('Acme');
    uno.company.projectCount = 2;
    const { unmount } = render(<EmpresaView initialData={uno} />);
    expect(screen.getByText('1 disponible')).toBeTruthy();
    unmount();
    const lleno = data('Acme');
    lleno.company.projectCount = 3;
    const { unmount: u2 } = render(<EmpresaView initialData={lleno} />);
    expect(screen.getByTestId('quota')).toBeTruthy();
    u2();
    render(<EmpresaView initialData={{ ...data('Acme'), quotaRequest: { id: 'q1', requestedMax: 5, note: null, createdAt: '2026-12-10T10:00:00Z' } }} />);
    expect(screen.getByTestId('quota')).toBeTruthy();
  });

  it('gestor o editor: el título no habla del cupo', () => {
    render(<EmpresaView initialData={{ ...data('Acme'), role: 'gestor' }} />);
    expect(screen.getByText('Quién trabaja en Acme')).toBeTruthy();
  });

  it('con initialError muestra el aviso y no pide nada', () => {
    render(<EmpresaView initialData={null} initialError="No se pudo cargar tu empresa. Probá de nuevo en un rato." />);
    expect(screen.getByRole('alert').textContent).toBe('No se pudo cargar tu empresa. Probá de nuevo en un rato.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renombrar se aplica ahí mismo, sin volver a pedir la ficha', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      new Response(JSON.stringify(init?.method === 'PATCH' ? { ok: true } : data('Otra'))));
    render(<EmpresaView initialData={data('Acme')} />);
    fireEvent.change(screen.getByLabelText(/Nombre visible/), { target: { value: '  Nueva ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.getByText('Quién trabaja en Nueva y cuánto cupo te queda')).toBeTruthy());
    expect(fetchMock.mock.calls.map((c) => c[1]?.method ?? 'GET')).toEqual(['PATCH']);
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
      expect(screen.getAllByText('Entró hace 2 horas').length).toBeGreaterThan(0);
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
      cargas: role === 'editor' ? null : {},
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
      expect(screen.queryByRole('checkbox', { name: 'Ceci recibe consultas' })).toBeNull();
      fireEvent.click(sw);
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/empresa/reparto', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ activo: true }) })));
      // La tabla y las tarjetas de celular tienen el mismo control.
      fireEvent.click((await screen.findAllByRole('checkbox', { name: 'Beto recibe consultas' }))[0]);
      await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/empresa/reparto', expect.objectContaining({ body: JSON.stringify({ reciben: [U2] }) })));
      expect((await screen.findAllByText('Le toca')).length).toBeGreaterThan(0);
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

    it('apagado: no aparece "Recibe nuevas" en las filas (no haría nada)', () => {
      render(<EmpresaView initialData={conReparto({ activo: false, reciben: [U2], siguiente: U2 })} />);
      expect(screen.queryByRole('checkbox', { name: 'Beto recibe consultas' })).toBeNull();
      expect(screen.getByText(/Al prenderlo, elegí quién recibe/)).toBeTruthy();
    });

    it('editor: no ve el reparto', () => {
      render(<EmpresaView initialData={conReparto({ activo: true, reciben: [U2], siguiente: U2 }, 'editor')} />);
      expect(screen.queryByText('Reparto de consultas')).toBeNull();
    });

    it('sin el reparto en la base: el administrador ve el aviso, el gestor nada', () => {
      const { unmount } = render(<EmpresaView initialData={conReparto(null)} />);
      expect(screen.getByText('Falta actualizar la base para usar el reparto automático.')).toBeTruthy();
      unmount();
      render(<EmpresaView initialData={conReparto(null, 'gestor')} />);
      expect(screen.queryByText('Reparto de consultas')).toBeNull();
    });
  });

  describe('equipo', () => {
    it('marca tu fila con "Vos" y protege al único administrador', () => {
      render(<EmpresaView initialData={equipo()} meId="u1" />);
      expect(screen.getAllByText('Vos').length).toBeGreaterThan(0);
      const rol = screen.getAllByRole('combobox', { name: 'Rol de a@b.c' })[0] as HTMLSelectElement;
      expect(rol.disabled).toBe(true);
      expect(screen.getAllByText('Único administrador').length).toBeGreaterThan(0);
      expect((screen.getAllByRole('button', { name: 'Salir de la empresa' })[0] as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getAllByRole('button', { name: 'Sacar a Beto de la empresa' })[0] as HTMLButtonElement).disabled).toBe(false);
    });

    it('con dos administradores, cualquiera se puede bajar', () => {
      render(<EmpresaView initialData={equipo({ members: [ana, persona('u2', 'Beto', 'administrador')] })} meId="u1" />);
      expect((screen.getAllByRole('combobox', { name: 'Rol de a@b.c' })[0] as HTMLSelectElement).disabled).toBe(false);
      expect(screen.queryByText('Único administrador')).toBeNull();
    });

    it('cambiar el rol pide confirmación con lo que cambia; si cancela no manda nada', async () => {
      confirmMock.mockResolvedValueOnce(false);
      render(<EmpresaView initialData={equipo()} meId="u1" />);
      fireEvent.change(screen.getAllByRole('combobox', { name: 'Rol de u3@b.c' })[0], { target: { value: 'gestor' } });
      await waitFor(() => expect(confirmMock).toHaveBeenCalled());
      expect(confirmMock.mock.calls[0][0].message).toBe('Ceci va a poder ver y atender las consultas.');
      expect(fetchMock).not.toHaveBeenCalled();

      fireEvent.change(screen.getAllByRole('combobox', { name: 'Rol de u2@b.c' })[0], { target: { value: 'administrador' } });
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(confirmMock.mock.calls[1][0].message).toContain('manejar el equipo');
      expect(llamadas()[0]).toEqual(['/api/admin/empresa/miembros/u2', 'PATCH', JSON.stringify({ role: 'administrador' })]);
      // Entre gestor y administrador se aplica ahí mismo, sin volver a pedir la ficha.
      await waitFor(() => expect((screen.getAllByRole('combobox', { name: 'Rol de u2@b.c' })[0] as HTMLSelectElement).value).toBe('administrador'));
      expect(llamadas()).toHaveLength(1);
    });

    it('pasar a editor (sin consultas) sí vuelve a pedir la ficha: cambian las consultas y el reparto', async () => {
      fetchMock.mockImplementation(async (_u: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'PATCH' ? { ok: true } : equipo())));
      render(<EmpresaView initialData={equipo()} meId="u1" />);
      fireEvent.change(screen.getAllByRole('combobox', { name: 'Rol de u2@b.c' })[0], { target: { value: 'editor' } });
      await waitFor(() => expect(llamadas().map((l) => l[1])).toEqual(['PATCH', 'GET']));
    });

    it('revocar saca la invitación ahí mismo', async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
      render(<EmpresaView renderedAt={Date.now()} initialData={equipo({ invitations: [{ id: 'i1', email: 'nuevo@b.c', role: 'gestor', createdAt: new Date().toISOString(), lastSentAt: null }]  })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Revocar la invitación a nuevo@b.c' }));
      await waitFor(() => expect(screen.queryByText('nuevo@b.c')).toBeNull());
      expect(llamadas()).toEqual([['/api/admin/empresa/invitaciones/i1', 'DELETE', null]]);
    });

    it('sacarte a vos mismo avisa que perdés el acceso', async () => {
      render(<EmpresaView initialData={equipo({ members: [ana, persona('u2', 'Beto', 'administrador')] })} meId="u1" />);
      fireEvent.click(screen.getAllByRole('button', { name: 'Salir de la empresa' })[0]);
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(confirmMock.mock.calls[0][0].message).toContain('perder el acceso');
      expect(llamadas()[0]).toEqual(['/api/admin/empresa/miembros/u1', 'DELETE', null]);
    });

    it('columna Consultas: abiertas con link a Consultas filtrado y cuántas sin responder', () => {
      render(<EmpresaView initialData={equipo({ cargas: { u2: { abiertas: 4, sinResponder: 2, vencidas: 0 } } })} />);
      const link = screen.getAllByRole('link', { name: '4 abiertas' })[0];
      expect(link.getAttribute('href')).toBe('/admin/consultas?responsable=u2');
      expect(screen.getAllByText('2 sin responder').length).toBeGreaterThan(0);
      expect(screen.getAllByRole('link', { name: '2 sin responder de Beto' })[0].getAttribute('href')).toBe('/admin/consultas?responsable=u2&status=nuevo');
      // La tarjeta del celular dice "consultas" (no hay encabezado de columna).
      expect(screen.getAllByRole('link', { name: '4 consultas abiertas' }).length).toBeGreaterThan(0);
      expect(screen.getAllByText('Ninguna abierta').length).toBeGreaterThan(0); // Ana
      expect(screen.getAllByText('No atiende').length).toBeGreaterThan(0); // Ceci, editora
    });

    it('columna Consultas: las del paso vencido llevan a Consultas filtrado por esa persona y "Paso vencido"', () => {
      render(<EmpresaView initialData={equipo({ cargas: { u2: { abiertas: 4, sinResponder: 0, vencidas: 2 }, u1: { abiertas: 0, sinResponder: 0, vencidas: 1 } } })} />);
      expect(screen.getAllByRole('link', { name: '2 con el próximo paso vencido de Beto' })[0].getAttribute('href')).toBe('/admin/consultas?responsable=u2&paso=vencido');
      expect(screen.getAllByText('2 vencidas').length).toBeGreaterThan(0);
      expect(screen.queryByText('0 sin responder')).toBeNull();
      // Ana: ninguna abierta (sin link a "0 abiertas"), pero una cerrada con el paso vencido.
      expect(screen.queryByRole('link', { name: '0 abiertas' })).toBeNull();
      expect(screen.getAllByText('1 vencida').length).toBeGreaterThan(0);
    });

    it('sin cargas (quien mira es editor) no hay columna Consultas', () => {
      render(<EmpresaView initialData={equipo({ cargas: null })} />);
      expect(screen.queryByText('No atiende')).toBeNull();
      expect(screen.queryByRole('columnheader', { name: 'Consultas' })).toBeNull();
    });

    it('sacar a alguien con consultas abiertas: elegís a quién pasárselas', async () => {
      fetchMock.mockImplementation(async (_u: string, init?: RequestInit) =>
        new Response(JSON.stringify(init?.method === 'DELETE' ? { ok: true, reasignadas: 3 } : equipo())));
      render(<EmpresaView initialData={equipo({ cargas: { u2: { abiertas: 3, sinResponder: 1, vencidas: 0 } } })} meId="u1" />);
      fireEvent.click(screen.getAllByRole('button', { name: 'Sacar a Beto de la empresa' })[0]);
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog.textContent).toContain('3 consultas abiertas');
      expect(dialog.textContent).toContain('(1 sin responder)');
      expect(confirmMock).not.toHaveBeenCalled();
      // Solo administradores y gestores (no Ceci, ni Beto mismo).
      const destino = screen.getByRole('combobox', { name: 'Pasarlas a' }) as HTMLSelectElement;
      expect([...destino.options].map((o) => o.textContent)).toEqual(['Ana']);
      fireEvent.click(screen.getByRole('button', { name: 'Sacar' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(llamadas()[0]).toEqual(['/api/admin/empresa/miembros/u2?reasignar=u1', 'DELETE', null]);
    });

    it('pasar a editor con consultas abiertas: se pueden dejar sin asignar', async () => {
      fetchMock.mockImplementation(async (_u: string, init?: RequestInit) =>
        new Response(JSON.stringify(init?.method === 'PATCH' ? { ok: true, reasignadas: 1 } : equipo())));
      render(<EmpresaView initialData={equipo({ cargas: { u2: { abiertas: 1, sinResponder: 0, vencidas: 0 } } })} meId="u1" />);
      fireEvent.change(screen.getAllByRole('combobox', { name: 'Rol de u2@b.c' })[0], { target: { value: 'editor' } });
      await screen.findByRole('alertdialog');
      fireEvent.click(screen.getByRole('radio', { name: /Dejarlas sin asignar/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Pasar a editor' }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(llamadas()[0]).toEqual(['/api/admin/empresa/miembros/u2', 'PATCH', JSON.stringify({ role: 'editor', reasignar: 'sin' })]);
    });

    it('cancelar el diálogo no cambia nada', async () => {
      render(<EmpresaView initialData={equipo({ cargas: { u2: { abiertas: 2, sinResponder: 0, vencidas: 0 } } })} />);
      fireEvent.click(screen.getAllByRole('button', { name: 'Sacar a Beto de la empresa' })[0]);
      await screen.findByRole('alertdialog');
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('invitaciones: cuándo se mandó y reenviar', async () => {
      const renderedAt = Date.now(); // reciente: no recarga la ficha al montar
      fetchMock.mockImplementation(async (_u: string, init?: RequestInit) =>
        new Response(JSON.stringify(init?.method === 'POST' ? { ok: true, lastSentAt: new Date(renderedAt).toISOString() } : equipo())));
      render(<EmpresaView
        renderedAt={renderedAt}
        initialData={equipo({ invitations: [{ id: 'i1', email: 'nuevo@b.c', role: 'gestor', createdAt: new Date(renderedAt - 2 * 86_400_000).toISOString(), lastSentAt: null }]  })}
      />);
      expect(screen.getByText(/Enviada hace 2 días/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Reenviar la invitación a nuevo@b.c' }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(llamadas()[0]).toEqual(['/api/admin/empresa/invitaciones/i1', 'POST', null]);
      // Queda anotado cuándo, sin volver a pedir la ficha.
      expect(await screen.findByText(/Reenviada (ahora|hace \d+ segundos?)/)).toBeTruthy();
      expect(screen.queryByText(/Enviada hace 2 días/)).toBeNull();
      expect(llamadas()).toHaveLength(1);
    });

    it('invitaciones: con un reenvío anterior dice cuándo fue', () => {
      const renderedAt = Date.now();
      render(<EmpresaView renderedAt={renderedAt} initialData={equipo({ invitations: [
        { id: 'i1', email: 'nuevo@b.c', role: 'gestor', createdAt: new Date(renderedAt - 5 * 86_400_000).toISOString(), lastSentAt: new Date(renderedAt - 86_400_000).toISOString() },
      ] })} />);
      expect(screen.getByText(/Reenviada hace 1 día/)).toBeTruthy();
    });

    it('invitaciones: cambiar el rol se aplica ahí mismo y avisa que el mail dice el anterior', async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
      render(<EmpresaView renderedAt={Date.now()} initialData={equipo({ invitations: [
        { id: 'i1', email: 'nuevo@b.c', role: 'gestor', createdAt: new Date().toISOString(), lastSentAt: null },
      ] })} />);
      const sel = screen.getByRole('combobox', { name: 'Rol de la invitación a nuevo@b.c' }) as HTMLSelectElement;
      fireEvent.change(sel, { target: { value: 'editor' } });
      await waitFor(() => expect(sel.value).toBe('editor'));
      expect(llamadas()).toEqual([['/api/admin/empresa/invitaciones/i1', 'PATCH', JSON.stringify({ role: 'editor' })]]);
      expect(toastMock).toHaveBeenCalledWith(expect.stringContaining('reenviala'));
    });
  });

  describe('orden y búsqueda', () => {
    const nombres = () => [...document.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('.font-medium')?.textContent);

    it('administradores, gestores y editores; dentro de cada rol por nombre', () => {
      render(<EmpresaView initialData={equipo({ members: [persona('u3', 'Ceci', 'editor'), persona('u2', 'Zoe', 'gestor'), persona('u4', 'Ángel', 'gestor'), ana] })} />);
      expect(nombres()).toEqual(['Ana', 'Ángel', 'Zoe', 'Ceci']);
    });

    it('con pocas personas no hay buscador', () => {
      render(<EmpresaView initialData={equipo()} />);
      expect(screen.queryByRole('searchbox', { name: 'Buscar persona' })).toBeNull();
    });

    it('con 7 o más: busca por nombre o mail, sin importar acentos', () => {
      const muchos = [ana, ...['Beto', 'Ceci', 'Dani', 'Eli', 'Fede', 'Gómez'].map((n, i) => persona(`u${i + 2}`, n, 'gestor'))];
      render(<EmpresaView initialData={equipo({ members: muchos })} />);
      const buscar = screen.getByRole('searchbox', { name: 'Buscar persona' });
      fireEvent.change(buscar, { target: { value: 'gomez' } });
      expect(nombres()).toEqual(['Gómez']);
      fireEvent.change(buscar, { target: { value: 'u3@' } });
      expect(nombres()).toEqual(['Ceci']);
      fireEvent.change(buscar, { target: { value: 'nadie' } });
      expect(screen.getByText('Nadie coincide con «nadie».')).toBeTruthy();
    });
  });

  describe('invitar', () => {
    const abrir = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Invitar' }));
      return screen.getByRole('dialog');
    };

    it('varios mails con un rol: manda la lista y cierra si salieron todas', async () => {
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => new Response(JSON.stringify(
        init?.method === 'POST'
          ? { ok: true, resultados: [{ email: 'x@y.com', estado: 'invitada' }, { email: 'z@y.com', estado: 'invitada' }] }
          : equipo(),
      ), { status: init?.method === 'POST' ? 201 : 200 }));
      render(<EmpresaView initialData={equipo()} />);
      abrir();
      expect(screen.getByText(/Atiende las consultas y ve las métricas/)).toBeTruthy();
      fireEvent.change(screen.getByRole('textbox', { name: 'Mails' }), { target: { value: 'X@y.com\nAna <z@y.com>' } });
      fireEvent.click(screen.getByRole('radio', { name: /Gestor/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Invitar a 2' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(llamadas()[0]).toEqual(['/api/admin/empresa/invitaciones', 'POST', JSON.stringify({ emails: ['x@y.com', 'z@y.com'], role: 'gestor' })]);
      expect(llamadas()[1]).toEqual(['/api/admin/empresa', 'GET', null]); // recarga la ficha
    });

    it('algo que no es mail: lo señala y no deja mandar', () => {
      render(<EmpresaView initialData={equipo()} />);
      const dialog = abrir();
      fireEvent.change(screen.getByRole('textbox', { name: 'Mails' }), { target: { value: 'x@y.com, hola' } });
      expect(screen.getByText('Revisá: hola')).toBeTruthy();
      expect((within(dialog).getByRole('button', { name: 'Invitar' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('las que no salieron: queda abierto con el motivo y deja para reintentar solo las que se pueden', async () => {
      fetchMock.mockImplementation(async (_u: string, init?: RequestInit) => new Response(JSON.stringify(
        init?.method === 'POST'
          ? { ok: true, resultados: [
              { email: 'nuevo@y.com', estado: 'invitada' },
              { email: 'yo@acme.com', estado: 'ya_miembro' },
              { email: 'tarde@y.com', estado: 'limite' },
            ] }
          : equipo(),
      ), { status: init?.method === 'POST' ? 201 : 200 }));
      render(<EmpresaView initialData={equipo()} />);
      abrir();
      const campo = screen.getByRole('textbox', { name: 'Mails' }) as HTMLTextAreaElement;
      fireEvent.change(campo, { target: { value: 'nuevo@y.com yo@acme.com tarde@y.com' } });
      fireEvent.click(screen.getByRole('button', { name: 'Invitar a 3' }));
      const aviso = await screen.findByText('2 no se pudieron invitar:');
      expect(aviso.parentElement?.textContent).toContain('yo@acme.com: ya está en el equipo');
      expect(aviso.parentElement?.textContent).toContain('tarde@y.com: llegaste al límite');
      expect(campo.value).toBe('tarde@y.com');
      expect(screen.getByRole('dialog')).toBeTruthy();
    });
  });
});

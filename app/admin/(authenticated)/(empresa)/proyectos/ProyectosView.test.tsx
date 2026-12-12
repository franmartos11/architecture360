// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const toastMock = vi.hoisted(() => vi.fn());
const confirmMock = vi.hoisted(() => vi.fn<(o: { title?: string; message: string }) => Promise<boolean>>(async () => true));
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toastMock }));
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => confirmMock }));
vi.mock('@/lib/hard-navigate', () => ({ hardNavigate: vi.fn() }));
import { hardNavigate } from '@/lib/hard-navigate';
const quotaProps = vi.hoisted(() => ({ current: null as null | { initialRequest?: unknown; onChange?: (r: unknown) => void } }));
vi.mock('@/components/admin/QuotaRequestForm', () => ({
  default: (p: { initialRequest?: unknown; onChange?: (r: unknown) => void }) => { quotaProps.current = p; return null; },
}));
vi.mock('@/components/admin/PendingInvitations', () => ({ default: () => null }));
vi.mock('@/components/admin/DeleteProjectModal', () => ({
  default: (p: { project: { name: string } | null; onDeleted: () => void }) =>
    p.project ? <button type="button" onClick={p.onDeleted}>{`Confirmar borrado de ${p.project.name}`}</button> : null,
}));

import ProyectosView, { type ProyectosInitial } from './ProyectosView';

const initial: ProyectosInitial = {
  projects: [{
    id: 'p1', slug: 'torre', name: 'Torre del Mar', location: null, masterplan_image: null, project_type: 'edificio', sale_mode: 'venta',
    published: true, updated_at: '2026-12-01T00:00:00Z', pendingLeadsCount: 0, role: 'dueño', progress: { done: 1, total: 3 },
  }] as unknown as ProyectosInitial['projects'],
  activeProjectId: null,
  company: { name: 'Acme', maxProjects: 5, projectCount: 1, role: 'administrador' },
};

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); quotaProps.current = null;
  toastMock.mockReset(); confirmMock.mockReset().mockResolvedValue(true); vi.mocked(hardNavigate).mockReset();
});

type Row = ProyectosInitial['projects'][number];
const proyecto = (o: Partial<Row>): Row => ({ ...initial.projects[0], missing: [], progress: { done: 3, total: 3 }, ...o } as Row);
const con = (projects: Row[], extra: Partial<ProyectosInitial> = {}): ProyectosInitial => ({ ...initial, projects, ...extra });
const nombres = () => screen.getAllByRole('button').filter((b) => b.className.includes('font-display')).map((b) => b.childNodes[0].textContent);

describe('ProyectosView', () => {
  it('con initial pinta la lista sin pedir nada al montar', () => {
    render(<ProyectosView initial={initial} />);
    expect(screen.getByText('Torre del Mar')).toBeTruthy();
    expect(screen.getByText('1 de 5').parentElement?.textContent).toBe('1 de 5 proyectos');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('con initialError muestra el aviso y no pide nada', () => {
    render(<ProyectosView initial={null} initialError="No se pudieron cargar tus proyectos." />);
    expect(screen.getByRole('alert').textContent).toContain('No se pudieron cargar tus proyectos.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('página vieja (atrás/adelante): vuelve a pedir la lista sin taparla con el esqueleto', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ...initial, projects: [{ ...initial.projects[0], name: 'Torre Nueva' }] })));
    render(<ProyectosView initial={initial} renderedAt={Date.now() - 60_000} />);
    expect(screen.getByText('Torre del Mar')).toBeTruthy();
    expect(await screen.findByText('Torre Nueva')).toBeTruthy();
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual(['/api/admin/projects']);
  });

  it('"Editado hace…" se cuenta con la hora del servidor', () => {
    const renderedAt = Date.parse('2026-12-01T02:59:58Z'); // 3 h menos 2 s después de la edición
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(renderedAt + 5_000); // en el navegador ya pasaron las 3 h
    try {
      const withoutMissing = { ...initial, projects: [{ ...initial.projects[0], missing: [] }] };
      render(<ProyectosView initial={withoutMissing} renderedAt={renderedAt} />);
      expect(screen.getByText('Editado hace 2 horas')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('tarjeta', () => {
    it('borrador con lo mínimo: "Listo para publicar" y el administrador lo publica desde la tarjeta', async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
      render(<ProyectosView initial={con([proyecto({ id: 'p1', name: 'Torre', published: false, publishMissing: [] })])} />);
      expect(screen.getByText('Listo para publicar')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Publicar' }));
      await waitFor(() => expect(toastMock).toHaveBeenCalledWith('«Torre» quedó publicado.'));
      expect(confirmMock.mock.calls[0][0].title).toBe('Publicar «Torre»');
      expect(fetchMock).toHaveBeenCalledWith('/api/admin/project?projectId=p1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ published: true }) }));
      expect(screen.getByText('Publicado')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Publicar' })).toBeNull();
      // Sin volver a pedir la lista.
      expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual(['/api/admin/project?projectId=p1']);
    });

    it('si el servidor no deja publicar, avisa y queda en borrador', async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: 'Falta la imagen principal' }), { status: 422 }));
      render(<ProyectosView initial={con([proyecto({ id: 'p1', name: 'Torre', published: false, publishMissing: [] })])} />);
      fireEvent.click(screen.getByRole('button', { name: 'Publicar' }));
      await waitFor(() => expect(toastMock).toHaveBeenCalledWith('Falta la imagen principal', 'error'));
      expect(screen.getByText('Borrador')).toBeTruthy();
    });

    it('borrador sin lo mínimo: dice qué le falta para publicar; un gestor ve el estado pero no publica', () => {
      const { unmount } = render(<ProyectosView initial={con([proyecto({ name: 'Torre', published: false, publishMissing: ['Imagen principal (vista aérea)', 'Al menos una unidad cargada'] })])} />);
      expect(screen.getByTitle('Para publicar: Imagen principal (vista aérea) y Al menos una unidad cargada')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Publicar' })).toBeNull();
      unmount();
      render(<ProyectosView initial={con([proyecto({ name: 'Torre', published: false, publishMissing: [], role: 'gestor' })], { company: { ...initial.company!, role: 'gestor' } })} />);
      expect(screen.getByText('Listo para publicar')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Publicar' })).toBeNull();
      // El rol es el de la empresa: no se repite en cada tarjeta.
      expect(screen.queryByText('Gestor')).toBeNull();
    });

    it('la portada se pide al tamaño de la tarjeta, no el original', () => {
      render(<ProyectosView initial={con([proyecto({ name: 'Torre', masterplan_image: '/aerial/view-1.png' })])} />);
      const img = document.querySelector('img') as HTMLImageElement;
      expect(img.getAttribute('src')).toContain('/_next/image?url=%2Faerial%2Fview-1.png');
      expect(img.getAttribute('sizes')).toContain('420px');
    });

    it('borrar saca la tarjeta y descuenta el cupo, sin volver a pedir la lista', async () => {
      render(<ProyectosView initial={con([proyecto({ id: 'a', name: 'Torre' }), proyecto({ id: 'b', name: 'Costa' })], { company: { ...initial.company!, projectCount: 2 } })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Opciones de Torre' }));
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar proyecto' }));
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar borrado de Torre' }));
      expect(nombres()).toEqual(['Costa']);
      expect(screen.getByText('1 de 5')).toBeTruthy();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('duplicar vuelve a pedir la lista sin taparla con el esqueleto', async () => {
      let soltar: (r: Response) => void = () => {};
      fetchMock.mockImplementation(async (url: string) => (url.endsWith('/duplicate')
        ? new Response('{}')
        : new Promise<Response>((r) => { soltar = r; })));
      render(<ProyectosView initial={con([proyecto({ id: 'a', name: 'Torre' })])} />);
      fireEvent.click(screen.getByRole('button', { name: 'Opciones de Torre' }));
      fireEvent.click(screen.getByRole('button', { name: 'Duplicar' }));
      await waitFor(() => expect(fetchMock.mock.calls.map((c) => String(c[0]))).toContain('/api/admin/projects'));
      expect(nombres()).toEqual(['Torre']); // la lista sigue a la vista mientras llega la nueva
      await act(async () => soltar(new Response(JSON.stringify(con([proyecto({ id: 'a', name: 'Torre' }), proyecto({ id: 'b', name: 'Torre (copia)' })])))));
      await waitFor(() => expect(nombres()).toContain('Torre (copia)'));
    });

    it('con algo por cargar lleva a Sitio; con todo cargado, al tablero', async () => {
      fetchMock.mockImplementation(async () => new Response('{}'));
      render(<ProyectosView initial={con([
        proyecto({ id: 'a', name: 'A', missing: ['Portada', 'Ubicación', 'Equipo'], progress: { done: 1, total: 3 } }),
        proyecto({ id: 'b', name: 'B' }),
      ])} />);
      expect(screen.getByTitle('Falta: Portada, Ubicación y Equipo')).toBeTruthy();
      // El progreso lo dicen el anillo y "Falta": el pie no lo repite.
      expect(screen.queryByText(/de 3 secciones/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /^A,/ }));
      await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/admin/sitio'));
      expect(fetchMock).toHaveBeenCalledWith('/api/admin/active-project', expect.objectContaining({ body: JSON.stringify({ projectId: 'a' }) }));
      cleanup();
      render(<ProyectosView initial={con([proyecto({ id: 'b', name: 'B' })])} />);
      fireEvent.click(screen.getByRole('button', { name: /^B,/ }));
      await waitFor(() => expect(hardNavigate).toHaveBeenLastCalledWith('/admin'));
    });

    it('si se cae la red al entrar: avisa y la lista no queda trabada', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
      render(<ProyectosView initial={con([proyecto({ name: 'Torre' })])} />);
      const card = screen.getByRole('button', { name: /^Torre,/ }) as HTMLButtonElement;
      fireEvent.click(card);
      await waitFor(() => expect(toastMock).toHaveBeenCalledWith('No se pudo entrar a ese proyecto.', 'error'));
      expect(card.disabled).toBe(false);
      expect(hardNavigate).not.toHaveBeenCalled();
    });

    it('marca el abierto y las consultas nuevas llevan a las nuevas de ese proyecto en Consultas', () => {
      render(<ProyectosView initial={con([proyecto({ id: 'p1', pendingLeadsCount: 3 })], { activeProjectId: 'p1' })} />);
      expect(screen.getByText('Abierto ahora')).toBeTruthy();
      const link = screen.getByRole('link', { name: '3 consultas nuevas' });
      expect(link.getAttribute('href')).toBe('/admin/consultas?project=p1&status=nuevo');
      expect(screen.queryByText(/con paso vencido/)).toBeNull();
    });

    it('las consultas con el paso vencido llevan al filtro "Paso vencido" de ese proyecto', () => {
      render(<ProyectosView initial={con([proyecto({ id: 'p1', name: 'Torre', overdueLeadsCount: 2 })])} />);
      const link = screen.getByRole('link', { name: '2 consultas con el próximo paso vencido en Torre' });
      expect(link.textContent).toBe('2 con paso vencido');
      expect(link.getAttribute('href')).toBe('/admin/consultas?project=p1&paso=vencido');
    });

    it('editor o proyecto solo para mostrar: sin consultas', () => {
      render(<ProyectosView initial={con([
        proyecto({ id: 'a', name: 'A', role: 'editor', pendingLeadsCount: 3, overdueLeadsCount: 1 }),
        proyecto({ id: 'b', name: 'B', sale_mode: 'showcase', pendingLeadsCount: 2, overdueLeadsCount: 1 }),
      ])} />);
      expect(screen.queryByRole('link', { name: /consultas nuevas/ })).toBeNull();
      expect(screen.queryByText(/con paso vencido/)).toBeNull();
    });
  });

  describe('menú ⋯', () => {
    it('se cierra tocando afuera o con Escape (el foco vuelve al ⋯)', () => {
      render(<ProyectosView initial={con([proyecto({ name: 'Torre' })])} />);
      const btn = screen.getByRole('button', { name: 'Opciones de Torre' });
      fireEvent.click(btn);
      expect(screen.getByRole('button', { name: 'Abrir tablero' })).toBeTruthy();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole('button', { name: 'Abrir tablero' })).toBeNull();
      fireEvent.click(btn);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('button', { name: 'Abrir tablero' })).toBeNull();
      expect(document.activeElement).toBe(btn);
    });

    it('tocar adentro del menú no lo cierra antes de tiempo', () => {
      render(<ProyectosView initial={con([proyecto({ name: 'Torre', missing: ['Equipo'] })])} />);
      fireEvent.click(screen.getByRole('button', { name: 'Opciones de Torre' }));
      const item = screen.getByRole('button', { name: 'Seguir cargando' });
      fireEvent.pointerDown(item);
      expect(screen.getByRole('button', { name: 'Seguir cargando' })).toBeTruthy();
    });

    it('duplicar pide confirmación con el cupo y no queda trabado si se cae la red', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
      render(<ProyectosView initial={con([proyecto({ name: 'Torre' })], { company: { ...initial.company!, projectCount: 3, maxProjects: 5 } })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Opciones de Torre' }));
      fireEvent.click(screen.getByRole('button', { name: 'Duplicar' }));
      await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.stringContaining('No se pudo duplicar'), 'error'));
      expect(confirmMock.mock.calls[0][0].message).toContain('te quedan 2');
      expect(confirmMock.mock.calls[0][0].message).toContain('«Torre (copia)»');
      expect((screen.getByRole('button', { name: /^Torre,/ }) as HTMLButtonElement).disabled).toBe(false);
    });

    it('sin cupo: Duplicar no está disponible', () => {
      render(<ProyectosView initial={con([proyecto({ name: 'Torre' })], { company: { ...initial.company!, projectCount: 5, maxProjects: 5 } })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Opciones de Torre' }));
      expect(screen.queryByRole('button', { name: 'Duplicar' })).toBeNull();
      expect(screen.getByText('Sin cupo: pedí más proyectos.')).toBeTruthy();
    });
  });

  describe('buscar, filtrar y ordenar', () => {
    const lista = () => con([
      proyecto({ id: 'a', name: 'Bosque', published: false, updated_at: '2026-12-03T00:00:00Z', progress: { done: 1, total: 4 }, missing: ['x'] }),
      proyecto({ id: 'b', name: 'Álamo', location: 'Córdoba', updated_at: '2026-12-01T00:00:00Z' }),
      proyecto({ id: 'c', name: 'Costa', updated_at: '2026-12-02T00:00:00Z', progress: { done: 2, total: 4 }, missing: ['y'] }),
    ]);

    it('por defecto, los editados hace poco primero; se puede por nombre o por lo que más falta', () => {
      render(<ProyectosView initial={lista()} />);
      expect(nombres()).toEqual(['Bosque', 'Costa', 'Álamo']);
      fireEvent.change(screen.getByRole('combobox', { name: 'Ordenar' }), { target: { value: 'nombre' } });
      expect(nombres()).toEqual(['Álamo', 'Bosque', 'Costa']);
      fireEvent.change(screen.getByRole('combobox', { name: 'Ordenar' }), { target: { value: 'falta' } });
      expect(nombres()).toEqual(['Bosque', 'Costa', 'Álamo']);
    });

    it('la búsqueda, el filtro y el orden vienen de la dirección y la acompañan al cambiar', () => {
      render(<ProyectosView initial={lista()} initialFiltros={{ q: 'o', estado: 'published', orden: 'nombre' }} />);
      expect(nombres()).toEqual(['Álamo', 'Costa']);
      expect((screen.getByRole('textbox', { name: 'Buscar en mis proyectos' }) as HTMLInputElement).value).toBe('o');
      expect(window.location.search).toBe('?q=o&estado=publicados&orden=nombre');
      fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Filtrar' })).getByRole('radio', { name: /^Todos/ }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Buscar en mis proyectos' }), { target: { value: '' } });
      expect(window.location.search).toBe('?orden=nombre');
    });

    it('los filtros dicen cuántos hay y la búsqueda no distingue acentos', () => {
      render(<ProyectosView initial={lista()} />);
      const filtros = screen.getByRole('radiogroup', { name: 'Filtrar' });
      expect(within(filtros).getByRole('radio', { name: 'Borradores 1' })).toBeTruthy();
      fireEvent.change(screen.getByRole('textbox', { name: 'Buscar en mis proyectos' }), { target: { value: 'alamo' } });
      expect(nombres()).toEqual(['Álamo']);
      fireEvent.change(screen.getByRole('textbox', { name: 'Buscar en mis proyectos' }), { target: { value: 'cordoba' } });
      expect(nombres()).toEqual(['Álamo']);
      expect(within(filtros).getByRole('radio', { name: 'Todos 1' })).toBeTruthy();
    });
  });

  describe('nuevo proyecto', () => {
    it('el botón abre la ventana; crear activa el proyecto y va a la carga guiada', async () => {
      fetchMock.mockImplementation(async (url: string) => new Response(JSON.stringify(url === '/api/admin/projects' ? { id: 'nuevo-1' } : {})));
      render(<ProyectosView initial={initial} />);
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Nuevo proyecto' }));
      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: /Loteo/ }));
      fireEvent.change(within(dialog).getByPlaceholderText('Ej: Loteo Zona Sur'), { target: { value: 'Torre Sur' } });
      // El link real (no un dominio inventado).
      expect(within(dialog).getByText(/\/proyecto\/torre-sur$|^torre-sur\./)).toBeTruthy();
      expect(within(dialog).queryByText(/arq360/)).toBeNull();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Crear y empezar' }));
      await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/admin/carga'));
      const alta = fetchMock.mock.calls.find((c) => c[0] === '/api/admin/projects');
      expect(JSON.parse(String(alta?.[1]?.body))).toMatchObject({ name: 'Torre Sur', projectType: 'loteo' });
      expect(fetchMock).toHaveBeenCalledWith('/api/admin/active-project', expect.objectContaining({ body: JSON.stringify({ projectId: 'nuevo-1' }) }));
    });

    it('si falla, lo dice en la ventana y deja volver a intentar', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
      render(<ProyectosView initial={initial} />);
      fireEvent.click(screen.getByRole('button', { name: 'Nuevo proyecto' }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByPlaceholderText('Ej: Loteo Zona Sur'), { target: { value: 'Torre Sur' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Crear y empezar' }));
      expect((await within(dialog).findByRole('alert')).textContent).toContain('No se pudo crear el proyecto');
      expect((within(dialog).getByRole('button', { name: 'Crear y empezar' }) as HTMLButtonElement).disabled).toBe(false);
      expect(hardNavigate).not.toHaveBeenCalled();
    });

    it('el cupo se ve arriba; sin cupo el botón pasa a pedir más', () => {
      const { unmount } = render(<ProyectosView initial={con(initial.projects, { company: { ...initial.company!, projectCount: 3, maxProjects: 5 } })} />);
      expect(screen.getByText('Te quedan 2')).toBeTruthy();
      unmount();
      render(<ProyectosView initial={con(initial.projects, { company: { ...initial.company!, projectCount: 5, maxProjects: 5 } })} />);
      expect(screen.getByText('Sin cupo para proyectos nuevos')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Nuevo proyecto' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Pedir más proyectos' }));
      expect(within(screen.getByRole('dialog')).getByText(/Llegaste al límite de 5 proyectos/)).toBeTruthy();
    });

    it('quien no es administrador no ve el botón ni el cupo; sin proyectos, se le dice por qué', () => {
      const { unmount } = render(<ProyectosView initial={con(initial.projects, { company: { ...initial.company!, role: 'gestor' } })} />);
      expect(screen.queryByRole('button', { name: 'Nuevo proyecto' })).toBeNull();
      expect(screen.queryByText('1 de 5')).toBeNull();
      unmount();
      render(<ProyectosView initial={con([], { company: { ...initial.company!, role: 'editor', projectCount: 0 } })} />);
      expect(screen.getByText('Tu empresa todavía no tiene proyectos')).toBeTruthy();
      expect(screen.getByText('Los proyectos nuevos los crea un administrador de tu empresa.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Crear el primer proyecto' })).toBeNull();
    });

    it('sin cupo y con un pedido esperando respuesta: el botón lo dice y la ventana lo recibe sin pedirlo', () => {
      const pedido = { id: 'q1', requestedMax: 7, note: null, createdAt: '2026-12-10T10:00:00Z' };
      render(<ProyectosView initial={con(initial.projects, { company: { ...initial.company!, projectCount: 5, maxProjects: 5 }, quotaRequest: pedido })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Pedido enviado' }));
      expect(quotaProps.current?.initialRequest).toEqual(pedido);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('al mandar el pedido desde la ventana, el botón pasa a "Pedido enviado"', () => {
      render(<ProyectosView initial={con(initial.projects, { company: { ...initial.company!, projectCount: 5, maxProjects: 5 }, quotaRequest: null })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Pedir más proyectos' }));
      expect(quotaProps.current?.initialRequest).toBeNull();
      act(() => quotaProps.current?.onChange?.({ id: 'q2', requestedMax: 6, note: null, createdAt: '2026-12-12T10:00:00Z' }));
      expect(screen.getByRole('button', { name: 'Pedido enviado' })).toBeTruthy();
    });

    describe('empresa en prueba', () => {
      const prueba = (trial: { expired: boolean; pending: boolean }, projectCount = 1) =>
        ({ ...initial.company!, maxProjects: 1, projectCount, trial });
      const VENCIDA = 'Tu prueba venció. Tu sitio no está en línea, pero todo lo que cargaste sigue guardado.';
      const SIN_CUPO = 'Tu prueba incluye 1 proyecto. Para sumar más, pasá a cliente.';

      it('vigente con el cupo lleno: la ventana ofrece "Quiero seguir" (pasar a cliente), nunca el pedido de cupo', async () => {
        render(<ProyectosView initial={con(initial.projects, { company: prueba({ expired: false, pending: false }) })} />);
        expect(screen.queryByRole('button', { name: 'Pedir más proyectos' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Nuevo proyecto' }));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText(SIN_CUPO)).toBeTruthy();
        expect(quotaProps.current).toBeNull();
        fireEvent.click(within(dialog).getByRole('button', { name: 'Quiero seguir' }));
        expect(await within(dialog).findByText('Te escribimos en breve.')).toBeTruthy();
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('/api/admin/empresa/cupo');
        expect(init.method).toBe('POST');
        expect(JSON.parse(String(init.body))).toEqual({ tipo: 'pasar_a_cliente' });
        expect(within(dialog).queryByRole('button', { name: 'Quiero seguir' })).toBeNull();
      });

      it('vencida: el aviso de vencida va antes que el cupo', () => {
        render(<ProyectosView initial={con(initial.projects, { company: prueba({ expired: true, pending: false }) })} />);
        expect(screen.getByText('Tu prueba venció')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Nuevo proyecto' }));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText(VENCIDA)).toBeTruthy();
        expect(within(dialog).queryByText(SIN_CUPO)).toBeNull();
        expect(within(dialog).getByRole('button', { name: 'Quiero seguir' })).toBeTruthy();
        expect(quotaProps.current).toBeNull();
      });

      it('vencida y sin proyectos: el aviso va en el centro, sin "Crear el primer proyecto"', () => {
        render(<ProyectosView initial={con([], { company: prueba({ expired: true, pending: false }, 0) })} />);
        expect(screen.getByText(VENCIDA)).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Quiero seguir' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Crear el primer proyecto' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Nuevo proyecto' })).toBeNull();
      });

      it('con el pedido de seguir pendiente: "Te escribimos en breve", sin botón y sin volver a pedir', () => {
        render(<ProyectosView initial={con(initial.projects, { company: prueba({ expired: false, pending: true }) })} />);
        fireEvent.click(screen.getByRole('button', { name: 'Pedido enviado' }));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText('Te escribimos en breve.')).toBeTruthy();
        expect(within(dialog).queryByRole('button', { name: 'Quiero seguir' })).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('si el pedido falla, el error queda en la ventana y se puede volver a intentar', async () => {
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Ya pediste seguir. Te escribimos en breve.' }), { status: 409 }));
        render(<ProyectosView initial={con(initial.projects, { company: prueba({ expired: true, pending: false }) })} />);
        fireEvent.click(screen.getByRole('button', { name: 'Nuevo proyecto' }));
        const dialog = screen.getByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Quiero seguir' }));
        expect((await within(dialog).findByRole('alert')).textContent).toBe('Ya pediste seguir. Te escribimos en breve.');
        expect(within(dialog).getByRole('button', { name: 'Quiero seguir' })).toBeTruthy();
      });

      it('vigente con lugar: crea como siempre', () => {
        render(<ProyectosView initial={con([], { company: prueba({ expired: false, pending: false }, 0) })} />);
        fireEvent.click(screen.getByRole('button', { name: 'Crear el primer proyecto' }));
        expect(within(screen.getByRole('dialog')).getByText('1 · ¿Qué forma tiene el desarrollo?')).toBeTruthy();
      });
    });

    it('sin proyectos: invita a crear el primero', () => {
      render(<ProyectosView initial={con([], { company: { ...initial.company!, projectCount: 0 } })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Crear el primer proyecto' }));
      expect(within(screen.getByRole('dialog')).getByText('1 · ¿Qué forma tiene el desarrollo?')).toBeTruthy();
      expect(screen.queryByRole('radiogroup', { name: 'Filtrar' })).toBeNull();
    });
  });
});

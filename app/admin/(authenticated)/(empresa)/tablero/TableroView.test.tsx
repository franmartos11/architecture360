// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/admin/ScheduleVisitSheet', () => ({ default: () => null }));

import TableroView from './TableroView';
import type { TableroData } from '@/lib/company/tablero-data';

const data = (name: string, range: '7' | '30' | 'all' = '30'): TableroData => ({
  range,
  company: { name, maxProjects: 8, projectCount: 1 },
  week: { days: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'], today: '2026-12-10' },
  now: '2026-12-10T18:00:00.000Z', // 15:00 en Argentina
  totals: { leads: 3, uncontacted: 1, upcomingVisits: 0, visitsDone: 0, visitors: 5, fromSite: 2 },
  funnel: [],
  projects: [{ id: 'p1', name: 'Torre I', slug: 't', published: true, visitors: 5, leads: 3, uncontacted: 1, upcomingVisits: 0, unitsTotal: 2, unitsSold: 1 }],
  origenes: [{ label: 'WhatsApp', count: 2 }, { label: 'Sin origen', count: 1 }],
  attention: [], pasos: { vencidos: 0, paraHoy: 0 }, later: [], weekVisits: [], visitorsFailed: [], porCerrar: [], porCerrarTotal: 0, previo: null, cerradas: 0,
} as unknown as TableroData);

class RO { observe() {} unobserve() {} disconnect() {} }

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify(data('Acme', '7'))));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('ResizeObserver', RO);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('TableroView', () => {
  it('con initialData pinta sin pedir nada al montar', () => {
    render(<TableroView initialData={data('Acme')} />);
    expect(screen.getByText(/Jueves 10 de diciembre · Acme/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('con initialError muestra el error y no pide nada', () => {
    render(<TableroView initialData={null} initialError="No se pudo cargar el tablero." />);
    expect(screen.getByRole('alert').textContent).toBe('No se pudo cargar el tablero.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('al cambiar el período pide solo lo que depende de él y lo suma a lo que está', async () => {
    const lead = { id: 'l1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', status: 'nuevo', unitName: null, source: null, phone: null, email: null, createdAt: '2026-12-09T10:00:00Z', ageDays: 1, assignedTo: null, assignedName: null, nextStep: null, nextStepAt: null };
    // Lo que devuelve &parte=periodo: sin lo de hoy (para hacer, semana…).
    const periodo = Object.fromEntries(Object.entries({ ...data('Acme', '7'), totals: { ...data('Acme').totals, leads: 9 } })
      .filter(([k]) => !['attention', 'week', 'weekVisits', 'company', 'now'].includes(k)));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(periodo)));
    render(<TableroView initialData={{ ...data('Acme'), attention: [lead] } as TableroData} />);
    fireEvent.click(screen.getByRole('radio', { name: '7 días' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/empresa/tablero?range=7&parte=periodo');
    expect(await screen.findByText('Últimos 7 días · 9 consultas')).toBeTruthy();
    // Lo de hoy sigue: no vino en la respuesta.
    expect(screen.getByText('Ana')).toBeTruthy();
  });

  it('mientras carga el período nuevo, los subtítulos siguen diciendo el que se ve; si falla, la pestaña vuelve', async () => {
    let falla!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((res) => { falla = res; }));
    render(<TableroView initialData={data('Acme')} />);
    fireEvent.click(screen.getByRole('radio', { name: '7 días' }));
    expect(screen.getByText('Últimos 30 días · 3 consultas')).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).toBeTruthy();
    falla(new Response(JSON.stringify({ error: 'No se pudo cargar el tablero.' }), { status: 500 }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('radio', { name: '30 días' }).getAttribute('aria-checked')).toBe('true');
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('muestra de dónde llegan las consultas, con su porcentaje; sin inventario', () => {
    render(<TableroView initialData={data('Acme')} />);
    const list = screen.getByRole('list', { name: 'Consultas por origen' });
    expect(list.textContent).toContain('WhatsApp');
    expect(list.textContent).toContain('67 %');
    expect(list.textContent).toContain('Sin origen');
    expect(screen.queryByText('Inventario')).toBeNull();
    expect(screen.queryByLabelText('Proyecto del inventario')).toBeNull();
  });

  it('un initialData nuevo (router.refresh) no pisa el filtro elegido ni vuelve a pedir', async () => {
    const { rerender } = render(<TableroView initialData={data('Acme')} />);
    fireEvent.click(screen.getByRole('radio', { name: '7 días' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    rerender(<TableroView initialData={data('Otra', '30')} />);
    expect(screen.getByRole('radio', { name: '7 días' }).getAttribute('aria-checked')).toBe('true');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('página vieja (atrás/adelante con el caché del router): se vuelve a pedir una vez al montar', async () => {
    render(<TableroView initialData={data('Acme')} renderedAt={Date.now() - 60_000} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/empresa/tablero?range=30');
    expect(await screen.findByText(/Jueves 10 de diciembre · Acme/)).toBeTruthy();
  });

  it('recién armada en el servidor: no pide nada', async () => {
    render(<TableroView initialData={data('Acme')} renderedAt={Date.now() - 1_000} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tiempo de respuesta: el típico de la empresa y una fila por persona; sin asignar solo con sus pendientes', () => {
    const H = 3_600_000;
    const conRespuesta = {
      ...data('Acme'),
      respuesta: {
        respondidas: 3, medianaMs: 3 * H,
        filas: [
          { userId: 'u1', name: 'Agustín', respondidas: 2, medianaMs: 2 * H, enElDia: 1, sinResponder: 0 },
          { userId: null, name: 'Sin asignar', respondidas: 0, medianaMs: null, enElDia: 0, sinResponder: 4 },
        ],
      },
    } as TableroData;
    render(<TableroView initialData={conRespuesta} />);
    const card = screen.getByRole('heading', { name: 'Tiempo de respuesta' }).closest('div')!.parentElement!.parentElement!;
    expect(card.textContent).toContain('Típico de la empresa: 3 h');
    expect(card.textContent).toContain('Agustín');
    expect(card.textContent).toContain('2 h');
    expect(card.textContent).toContain('50 %');
    expect(card.textContent).toContain('Sin asignar');
  });

  it('sin el dato (respuesta vieja de la API) no muestra la tarjeta', () => {
    render(<TableroView initialData={data('Acme')} />);
    expect(screen.queryByRole('heading', { name: 'Tiempo de respuesta' })).toBeNull();
  });

  it('el período está arriba, en el encabezado, y el encabezado dice la fecha de hoy', () => {
    render(<TableroView initialData={data('Acme')} />);
    expect(screen.getByText('Jueves 10 de diciembre · Acme')).toBeTruthy();
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
    expect(screen.queryByText(/proyectos del cupo/)).toBeNull();
  });

  it('embudo: arranca en Consultas y los visitantes van aparte, sin pasar del 100 %', () => {
    const d = {
      ...data('Acme'),
      totals: { ...data('Acme').totals, visitors: 10, fromSite: 30 },
      funnel: [{ key: 'leads', label: 'Consultas', count: 40, pct: 100 }, { key: 'contacted', label: 'Contactadas', count: 10, pct: 25 }],
      visitorsFailed: ['p9'],
    } as TableroData;
    render(<TableroView initialData={d} />);
    expect(screen.queryByText('Visitantes del sitio')).toBeNull();
    expect(screen.getByText('25 % del paso anterior')).toBeTruthy();
    const line = document.querySelector('[data-visitantes]')!.textContent!;
    expect(line).toContain('10 visitantes del sitio · 30 consultaron desde el sitio (100 %)');
    expect(line).toContain('No se pudieron leer los visitantes de un proyecto');
  });

  it('proyecto sin visitantes leídos: "—" en su fila', () => {
    render(<TableroView initialData={{ ...data('Acme'), visitorsFailed: ['p1'] } as TableroData} />);
    const row = screen.getAllByText('Torre I')[0].closest('tr')!;
    expect(row.textContent).toContain('—');
  });

  it('"Sin responder" lleva a Consultas filtrada por proyecto y por responsable', () => {
    const d = {
      ...data('Acme'),
      respuesta: { respondidas: 0, medianaMs: null, filas: [
        { userId: 'u1', name: 'Agustín', respondidas: 0, medianaMs: null, enElDia: 0, sinResponder: 2 },
        { userId: null, name: 'Sin asignar', respondidas: 0, medianaMs: null, enElDia: 0, sinResponder: 4 },
      ] },
    } as TableroData;
    render(<TableroView initialData={d} />);
    const hrefs = screen.getAllByRole('link', { name: /sin responder: ver en Consultas/ }).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/admin/consultas?status=nuevo&project=p1');
    expect(hrefs).toContain('/admin/consultas?status=nuevo&responsable=u1');
    expect(hrefs).toContain('/admin/consultas?status=nuevo&responsable=sin');
  });

  describe('para hacer', () => {
    const lead = { id: 'l1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', status: 'nuevo', unitName: null, source: null, phone: null, email: null, createdAt: '2026-12-09T10:00:00Z', ageDays: 1, nextStep: null, nextStepAt: null };

    it('el responsable de cada consulta', () => {
      const d = {
        ...data('Acme'),
        attention: [{ ...lead, assignedTo: 'u1', assignedName: 'Agustín' }, { ...lead, id: 'l2', name: 'Beto', assignedTo: null, assignedName: null }],
      } as TableroData;
      render(<TableroView initialData={d} />);
      expect(screen.queryByText(/pendientes?$/)).toBeNull();
      expect(screen.getByText(/A cargo de/).textContent).toBe('A cargo de Agustín');
      expect(screen.getByText('Sin responsable')).toBeTruthy();
    });

    it('cuántas hay de cada cosa, cada una al filtro de Consultas que muestra esas', () => {
      render(<TableroView initialData={{ ...data('Acme'), pasos: { vencidos: 4, paraHoy: 2 } } as TableroData} />);
      // (la tarjeta del proyecto, en el celular, también dice "1 sin responder": esa va filtrada por proyecto)
      expect(screen.getAllByRole('link', { name: '1 sin responder' }).map((a) => a.getAttribute('href'))).toContain('/admin/consultas?status=nuevo');
      expect(screen.getByRole('link', { name: '4 con paso vencido' }).getAttribute('href')).toBe('/admin/consultas?paso=vencido');
      expect(screen.getByRole('link', { name: '2 para hoy' }).getAttribute('href')).toBe('/admin/consultas?paso=hoy');
      expect(screen.queryByRole('link', { name: 'Ver todas' })).toBeNull();
    });

    it('sin responder dice cuánto hace que llegó; una ya respondida dice el paso, sin antigüedad', () => {
      const d = {
        ...data('Acme'),
        attention: [
          { ...lead, ageDays: 12, assignedTo: null, assignedName: null },
          { ...lead, id: 'l2', name: 'Beto', status: 'contactado', ageDays: 40, nextStep: 'Mandar planos', nextStepAt: '2026-12-08', assignedTo: null, assignedName: null },
          { ...lead, id: 'l3', name: 'Caro', status: 'negociacion', ageDays: 30, nextStep: 'Llamar', nextStepAt: '2026-12-10', assignedTo: null, assignedName: null },
        ],
      } as TableroData;
      render(<TableroView initialData={d} />);
      const fila = (name: string) => screen.getByText(name).closest('li')!.textContent!;
      expect(fila('Ana')).toContain('Sin responder · 12 días');
      expect(fila('Beto')).toContain('Paso vencido');
      expect(fila('Beto')).toContain('venció el 8 dic');
      expect(fila('Beto')).not.toContain('40 días');
      expect(fila('Caro')).toContain('Paso para hoy');
      expect(fila('Caro')).toContain('Llamar · para hoy');
    });
  });

  it('visitas de hoy: las que no terminaron y las que se hicieron; las que terminaron sin marcar van a "por cerrar"', () => {
    const v = (id: string, start: string, end: string, status = 'agendada') => ({ id, projectId: 'p1', projectName: 'Torre I', name: id, start, end, status });
    const d = {
      ...data('Acme'),
      weekVisits: [
        v('termino', '2026-12-10T13:00:00Z', '2026-12-10T14:00:00Z'),
        v('hecha', '2026-12-10T14:00:00Z', '2026-12-10T15:00:00Z', 'realizada'),
        v('despues', '2026-12-10T20:00:00Z', '2026-12-10T21:00:00Z'),
      ],
    } as TableroData;
    render(<TableroView initialData={d} />);
    expect(screen.getByText(/Visitas de hoy/).textContent).toContain('2');
    expect(screen.queryByText(/· termino/)).toBeNull();
    expect(screen.getByText(/· hecha/).closest('a')!.textContent).toContain('Se hizo');
    expect(screen.getByText(/· despues/)).toBeTruthy();
  });

  it('esta semana: solo lo que queda (sin hoy ni días pasados), hasta 5', () => {
    const v = (id: string, start: string) => ({ id, projectId: 'p1', projectName: 'Torre I', name: id, start, end: start, status: 'agendada' });
    const d = {
      ...data('Acme'),
      weekVisits: [
        v('pasada', '2026-12-08T13:00:00Z'), v('hoy', '2026-12-10T13:00:00Z'),
        v('a', '2026-12-11T13:00:00Z'), v('b', '2026-12-11T15:00:00Z'), v('c', '2026-12-12T13:00:00Z'),
        v('d', '2026-12-12T15:00:00Z'), v('e', '2026-12-13T13:00:00Z'), v('f', '2026-12-13T15:00:00Z'),
        { ...v('hecha', '2026-12-11T11:00:00Z'), status: 'realizada' },
      ],
    } as TableroData;
    render(<TableroView initialData={d} />);
    const items = screen.getByRole('list', { name: 'Lo que queda de la semana' }).querySelectorAll('li');
    expect([...items].map((li) => li.textContent!.split('·')[1]?.trim().replace(/Agendada$/, ''))).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(items[0].textContent).toContain('vie, 11 dic, 10:00');
    expect(items[3].className).toContain('hidden sm:block');
    // La grilla cuenta también la que ya se hizo (vie 11: a, b y la hecha).
    expect(screen.getByText('vie').parentElement!.textContent).toBe('vie113');
    expect(screen.getByRole('link', { name: 'Ver agenda' }).getAttribute('href')).toBe('/admin/visitas');
  });

  describe('visitas por cerrar', () => {
    const visita = { id: 'v1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', start: '2026-12-09T13:00:00Z', end: '2026-12-09T14:00:00Z', status: 'confirmada' };
    const conPorCerrar = () => ({ ...data('Acme'), porCerrar: [visita], porCerrarTotal: 3 } as TableroData);

    it('sin ninguna, la sección no aparece', () => {
      render(<TableroView initialData={data('Acme')} />);
      expect(screen.queryByRole('list', { name: 'Visitas por cerrar' })).toBeNull();
    });

    it('"Se hizo" con más por cerrar que no se ven: la saca y vuelve a pedir el tablero para completar la lista', async () => {
      render(<TableroView initialData={conPorCerrar()} />);
      expect(screen.getByText(/Visitas por cerrar/).textContent).toContain('3');
      expect(screen.getByRole('link', { name: 'Ver todas' }).getAttribute('href')).toBe('/admin/visitas');
      fireEvent.click(screen.getByRole('button', { name: /^Se hizo: Ana/ }));
      expect(screen.queryByRole('button', { name: /^Se hizo: Ana/ })).toBeNull();
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/admin/whatsapp-bot/visitas/v1');
      expect(init.method).toBe('PATCH');
      expect(JSON.parse(String(init.body))).toEqual({ estado: 'realizada' });
      expect(String(fetchMock.mock.calls[1][0])).toBe('/api/admin/empresa/tablero?range=30');
    });

    it('"Se hizo" con la última por cerrar: suma la realizada acá, sin volver a pedir el tablero', async () => {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })));
      render(<TableroView initialData={{ ...data('Acme'), porCerrar: [visita], porCerrarTotal: 1 } as TableroData} />);
      fireEvent.click(screen.getByRole('button', { name: /^Se hizo: Ana/ }));
      await waitFor(() => expect(screen.getByText(/1 realizada en el período/)).toBeTruthy());
      await new Promise((r) => setTimeout(r, 0));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('list', { name: 'Visitas por cerrar' })).toBeNull();
    });

    it('"No vino" manda no_vino', async () => {
      render(<TableroView initialData={conPorCerrar()} />);
      fireEvent.click(screen.getByRole('button', { name: /^No vino: Ana/ }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toEqual({ estado: 'no_vino' });
    });

    it('si falla, la visita vuelve a la lista y no se pide el tablero', async () => {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'boom' }), { status: 500 }));
      render(<TableroView initialData={conPorCerrar()} />);
      fireEvent.click(screen.getByRole('button', { name: /^Se hizo: Ana/ }));
      expect(await screen.findByRole('button', { name: /^Se hizo: Ana/ })).toBeTruthy();
      expect(screen.getByText(/Visitas por cerrar/).textContent).toContain('3');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  it('compara consultas y ventas cerradas con el período anterior', () => {
    const d = {
      ...data('Acme'),
      totals: { ...data('Acme').totals, leads: 48 },
      funnel: [{ key: 'leads', label: 'Consultas', count: 48, pct: 100 }, { key: 'closed', label: 'Venta cerrada', count: 2, pct: 4 }],
      previo: { leads: 40, closed: 3 },
      cerradas: 2,
    } as TableroData;
    render(<TableroView initialData={d} />);
    const line = document.querySelector('[data-previo]')!.textContent!;
    expect(line).toBe('Contra los 30 días anteriores: consultas +20 % (40 → 48) · ventas cerradas −33 % (3 → 2)');
  });

  it('con "Todo" (sin período anterior) no compara', () => {
    render(<TableroView initialData={data('Acme', 'all')} />);
    expect(document.querySelector('[data-previo]')).toBeNull();
  });
});

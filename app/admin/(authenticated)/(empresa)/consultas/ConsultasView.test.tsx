// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';

const router = { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() };
let searchString = '';
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/consultas',
  useSearchParams: () => new URLSearchParams(searchString),
}));
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => vi.fn() }));
const confirmMock = vi.fn(async () => false);
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => confirmMock }));
vi.mock('@/components/admin/NewLeadSheet', () => ({ default: () => null }));
vi.mock('@/components/admin/ScheduleVisitSheet', () => ({ default: () => null }));
vi.mock('@/lib/open-project', () => ({ openProject: vi.fn() }));
// Seguimiento de mentira: un campo con estado propio que avisa "sin guardar".
vi.mock('@/components/admin/LeadFollowUp', () => ({
  UNSAVED_MESSAGE: 'Tenés cambios sin guardar. ¿Descartarlos?',
  default: function FollowUp({ onDirtyChange, members, onStage, onDiscardChange }: { onDirtyChange?: (d: boolean) => void; members: { userId: string; label: string }[]; onStage: (s: string) => void; onDiscardChange: (d: boolean) => void }) {
    const [v, setV] = useState('');
    return (
      <div>
        <button type="button" onClick={() => onStage('contactado')}>Pasar a contactado</button>
        <button type="button" onClick={() => onDiscardChange(true)}>Descartar de mentira</button>
        <input aria-label="Próximo paso" value={v} onChange={(e) => { setV(e.target.value); onDirtyChange?.(e.target.value !== ''); }} />
        <span data-testid="team">{members.map((m) => m.label).join(',')}</span>
      </div>
    );
  },
}));

import ConsultasView from './ConsultasView';
import type { CompanyLead, ConsultasData } from '@/lib/company/consultas-data';

const lead = (id: string, name: string, extra: Partial<CompanyLead> = {}): CompanyLead => ({
  id, projectId: 'p1', projectName: 'Torre I', name, email: null, phone: null, unitId: null, unitName: null, source: null,
  status: 'nuevo', createdAt: '2026-12-09T10:00:00Z', assignedTo: null, nextStep: null, nextStepAt: null, discardedAt: null,
  message: null, channel: null, calificacion: null, conversationId: null, locale: 'es', ...extra,
});
const data = (leads: CompanyLead[], nextCursor: string | null = null, all = leads.length): ConsultasData => ({
  leads,
  counts: { all, nuevo: all, contactado: 0, negociacion: 0, cerrado: 0, descartadas: 0 },
  nextCursor,
  projects: [{ id: 'p1', name: 'Torre I' }],
  sinResponder: all,
  pasos: { vencido: 0, hoy: 0 },
});
const DEFAULT_FILTERS_FOR_TEST = { stage: 'all', project: '', responsable: '', orden: '', q: '', paso: '' } as const;
const TEAM = [{ userId: '11111111-1111-4111-8111-111111111111', label: 'Ana' }];

class RO { observe() {} unobserve() {} disconnect() {} }

let fetchMock: ReturnType<typeof vi.fn>;
const apiCalls = () => fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('/api/admin/empresa/'));
beforeEach(() => {
  searchString = '';
  router.push.mockReset();
  confirmMock.mockReset().mockResolvedValue(false);
  fetchMock = vi.fn(async () => new Response(JSON.stringify(data([lead('l9', 'Nueva')]))));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('ResizeObserver', RO);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ConsultasView', () => {
  it('marca EN a quien escribió en inglés', async () => {
    render(<ConsultasView initialData={data([lead('l1', 'John', { locale: 'en' }), lead('l2', 'Ana', { locale: 'es' })])} initialTeam={TEAM} />);
    const marcas = screen.getAllByTitle('Habla inglés');
    expect(marcas.length).toBeGreaterThan(0);
    expect(marcas.every((m) => m.textContent === 'EN')).toBe(true);
    expect(screen.queryAllByText('EN')).toHaveLength(marcas.length);
  });

  it('con initialData pinta la bandeja y el equipo sin pedir nada al montar', async () => {
    searchString = 'consulta=l1';
    render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez')])} initialTeam={TEAM} />);
    expect(screen.getAllByText('Ana Pérez').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Filtros' }));
    expect(screen.getByRole('option', { name: 'Ana' })).toBeTruthy();
    expect(screen.getByTestId('team').textContent).toBe('Ana');
    await act(async () => {});
    expect(apiCalls()).toEqual([]);
  });

  it('con initialError muestra el error y no pide nada', async () => {
    render(<ConsultasView initialData={null} initialError="No se pudieron cargar las consultas." initialTeam={[]} />);
    expect(screen.getByRole('alert').textContent).toBe('No se pudieron cargar las consultas.');
    await act(async () => {});
    expect(apiCalls()).toEqual([]);
  });

  it('los filtros de la URL ya vienen puestos y no se vuelven a pedir', async () => {
    render(<ConsultasView initialData={data([])} initialTeam={TEAM} initialFilters={{ stage: 'nuevo', project: 'p1', responsable: 'sin', orden: 'recientes', q: 'ana', paso: '' }} />);
    expect((screen.getByLabelText('Responsable') as HTMLSelectElement).value).toBe('sin');
    expect((screen.getByLabelText('Proyecto') as HTMLSelectElement).value).toBe('p1');
    expect((screen.getByLabelText('Orden') as HTMLSelectElement).value).toBe('recientes');
    expect((screen.getByLabelText('Buscar') as HTMLInputElement).value).toBe('ana');
    expect(screen.getByRole('radio', { name: /^Sin responder/ }).getAttribute('aria-checked')).toBe('true');
    await new Promise((r) => setTimeout(r, 350)); // pasa la espera del buscador
    expect(apiCalls()).toEqual([]);
  });

  it('al cambiar un filtro pide la bandeja con ese filtro', async () => {
    render(<ConsultasView initialData={data([lead('l1', 'Ana')])} initialTeam={TEAM} />);
    expect(screen.queryByLabelText('Responsable')).toBeNull(); // plegados detrás de "Filtros"
    fireEvent.click(screen.getByRole('button', { name: 'Filtros' }));
    fireEvent.change(screen.getByLabelText('Responsable'), { target: { value: 'sin' } });
    await waitFor(() => expect(apiCalls()).toHaveLength(1));
    expect(apiCalls()[0]).toBe('/api/admin/empresa/consultas?responsable=sin');
  });

  it('?consulta= fuera de la lista: usa initialLead sin pedirla', async () => {
    searchString = 'consulta=lx';
    render(<ConsultasView initialData={data([lead('l1', 'Otra')])} initialTeam={TEAM} initialLead={lead('lx', 'Descartada', { discardedAt: '2026-12-10T09:00:00Z' })} />);
    expect(screen.getByRole('heading', { name: 'Descartada' })).toBeTruthy();
    await act(async () => {});
    expect(apiCalls()).toEqual([]);
  });

  it('?consulta= que no existe: "No encontramos esa consulta" sin pedirla', async () => {
    searchString = 'consulta=nada';
    render(<ConsultasView initialData={data([lead('l1', 'Otra')])} initialTeam={TEAM} initialLead={null} />);
    expect(screen.getByText('No encontramos esa consulta')).toBeTruthy();
    await act(async () => {});
    expect(apiCalls()).toEqual([]);
  });

  it('elegir una consulta cambia ?consulta= sin volver a armar la página en el servidor', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    render(<ConsultasView initialData={data([lead('l1', 'Ana'), lead('l2', 'Beto')])} initialTeam={TEAM} />);
    fireEvent.click(screen.getByText('Beto'));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(push.mock.calls[0][2]).toBe('/admin/consultas?consulta=l2');
    expect(router.push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it('un initialData nuevo (router.refresh) no pisa la consulta abierta, lo escrito ni el aviso de cambios sin guardar', async () => {
    searchString = 'consulta=l1';
    const { rerender } = render(<ConsultasView initialData={data([lead('l1', 'Ana'), lead('l2', 'Beto')])} initialTeam={TEAM} />);
    fireEvent.change(screen.getByLabelText('Próximo paso'), { target: { value: 'Llamar el lunes' } });
    rerender(<ConsultasView initialData={data([lead('l1', 'Ana cambiada'), lead('l3', 'Otro')])} initialTeam={[]} />);
    expect((screen.getByLabelText('Próximo paso') as HTMLInputElement).value).toBe('Llamar el lunes');
    expect(screen.getByRole('heading', { name: 'Ana' })).toBeTruthy();
    expect(screen.getByText('Beto')).toBeTruthy();
    expect(screen.getByTestId('team').textContent).toBe('Ana');
    // Cambiar de consulta con algo sin guardar sigue preguntando.
    fireEvent.click(screen.getByText('Beto'));
    await waitFor(() => expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({ message: 'Tenés cambios sin guardar. ¿Descartarlos?' })));
    expect(apiCalls()).toEqual([]);
  });

  it('página vieja (atrás/adelante): vuelve a pedir la bandeja con los mismos filtros, una vez', async () => {
    render(<ConsultasView initialData={data([lead('l1', 'Ana')])} initialTeam={TEAM} initialFilters={{ stage: 'all', project: 'p1', responsable: '', orden: '', q: '', paso: '' }} renderedAt={Date.now() - 60_000} />);
    await waitFor(() => expect(apiCalls()).toEqual(['/api/admin/empresa/consultas?project=p1']));
    expect(await screen.findByText('Nueva')).toBeTruthy();
    expect(apiCalls()).toHaveLength(1);
  });

  it('la antigüedad se cuenta con la hora del servidor (la hidratación coincide)', async () => {
    const renderedAt = Date.parse('2026-12-04T11:59:58Z'); // 3 días menos 2 s después de la consulta
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(renderedAt + 5_000); // en el navegador ya pasaron los 3 días
    try {
      render(<ConsultasView initialData={data([lead('l1', 'Ana', { createdAt: '2026-12-01T12:00:00Z' })])} initialTeam={TEAM} renderedAt={renderedAt} />);
      expect(screen.getByText('hace 2 d')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cambiar la etapa avisa al menú (sin volver a armar la página)', async () => {
    fetchMock.mockImplementation(async () => new Response('{}'));
    const changed = vi.fn();
    window.addEventListener('atrium:leads-changed', changed);
    searchString = 'consulta=l1';
    render(<ConsultasView initialData={data([lead('l1', 'Ana')])} initialTeam={TEAM} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pasar a contactado' }));
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(router.refresh).not.toHaveBeenCalled();
    window.removeEventListener('atrium:leads-changed', changed);
  });

  it('"Cargar más" pide la página siguiente con el cursor y la agrega abajo', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(data([lead('l2', 'Beto'), lead('l1', 'Ana repetida')], null, 2))));
    render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez')], 'c1|x', 3)} initialTeam={TEAM} initialFilters={{ stage: 'all', project: 'p1', responsable: '', orden: '', q: '', paso: '' }} />);
    expect(screen.getByText('1 de 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Cargar más \(2 restantes\)/ }));
    await waitFor(() => expect(screen.getByText('Beto')).toBeTruthy());
    expect(apiCalls()).toEqual([`/api/admin/empresa/consultas?project=p1&cursor=${encodeURIComponent('c1|x')}`]);
    expect(screen.getByText('Ana Pérez')).toBeTruthy();
    expect(screen.queryByText('Ana repetida')).toBeNull(); // no repite la que ya estaba
    expect(screen.queryByRole('button', { name: /Cargar más/ })).toBeNull(); // no hay más
    expect(screen.getByText('2 consultas')).toBeTruthy();
  });

  it('si falla la página siguiente, avisa y deja reintentar', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 500 }));
    render(<ConsultasView initialData={data([lead('l1', 'Ana')], 'c1|x', 3)} initialTeam={TEAM} />);
    fireEvent.click(screen.getByRole('button', { name: /Cargar más/ }));
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('No se pudieron cargar más.');
  });

  it('descartar saca la consulta de la lista y corrige los conteos sin volver a pedir la bandeja', async () => {
    fetchMock.mockImplementation(async () => new Response('{}'));
    searchString = 'consulta=l1';
    render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez'), lead('l2', 'Beto')])} initialTeam={TEAM} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descartar de mentira' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: /^Descartadas 1/ })).toBeTruthy());
    expect(screen.getByRole('radio', { name: /^Todas 1/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Sin responder 1/ })).toBeTruthy();
    expect(screen.queryAllByText('Ana Pérez')).toHaveLength(0);
    // La bandeja no se vuelve a pedir (el mock no saca ?consulta= de la URL: a lo sumo la busca sola).
    expect(apiCalls().filter((u) => !u.includes('id='))).toEqual([]);
  });

  it('tarjeta y detalle: sin nombre usa el mail, etapa en singular, mensaje y calificación del bot', async () => {
    searchString = 'consulta=l1';
    const l = lead('l1', '', {
      name: null, email: 'ana@mail.com', source: 'chat_web', unitName: 'D2-A', message: 'Quiere visitar el sábado.\nTiene crédito.',
      channel: 'RE/MAX Centro', calificacion: { temperatura: 'caliente', presupuesto: 'USD 120.000', ambientes: null, proposito: null, plazo: null, financiacion: null, actualizada_at: '2026-12-09T10:00:00Z' },
    });
    render(<ConsultasView initialData={data([l])} initialTeam={TEAM} />);
    expect(screen.getByRole('heading', { name: 'ana@mail.com' })).toBeTruthy();
    expect(screen.getByText('“Quiere visitar el sábado.”')).toBeTruthy(); // primer renglón en la tarjeta
    // La etapa nuevo se llama "Sin responder" (tarjeta y pestaña); el detalle no repite la etapa arriba.
    expect(screen.getAllByText('Sin responder').length).toBeGreaterThan(0);
    expect(screen.getByText('Consultó por la unidad D2-A de Torre I desde el chat del sitio · 9 de dic de 2026')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Resumen del chat' })).toBeTruthy();
    expect(screen.getByText('RE/MAX Centro')).toBeTruthy();
    expect(screen.getByText('USD 120.000')).toBeTruthy();
  });

  it('el título cuenta las sin responder de toda la empresa, no las de la búsqueda', () => {
    const d = { ...data([lead('l1', 'Ana')]), sinResponder: 9 };
    render(<ConsultasView initialData={d} initialTeam={TEAM} initialFilters={{ ...DEFAULT_FILTERS_FOR_TEST, q: 'ana' }} />);
    expect(screen.getByText('9 sin responder')).toBeTruthy();
  });

  it('con filtro de responsable, la que ya es de otra persona queda atenuada (sale al actualizar)', () => {
    render(<ConsultasView initialData={data([lead('l1', 'Ana', { assignedTo: TEAM[0].userId }), lead('l2', 'Beto')])} initialTeam={TEAM} initialFilters={{ ...DEFAULT_FILTERS_FOR_TEST, responsable: 'sin' }} />);
    expect(screen.getByText('Ana', { selector: 'span.font-semibold' }).closest('li')?.className).toContain('opacity-60');
    expect(screen.getByText('Beto').closest('li')?.className).not.toContain('opacity-60');
  });

  it('accesos por el próximo paso: con su número, solo si hay alguna, y piden la bandeja con ?paso=', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ...data([]), pasos: { vencido: 3, hoy: 0 } })));
    render(<ConsultasView initialData={{ ...data([lead('l1', 'Ana')]), pasos: { vencido: 3, hoy: 0 } }} initialTeam={TEAM} />);
    const vencido = screen.getByRole('button', { name: 'Paso vencido 3' });
    expect(screen.queryByRole('button', { name: /Para hoy/ })).toBeNull(); // ninguna para hoy
    fireEvent.click(vencido);
    expect(vencido.getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(apiCalls()).toEqual(['/api/admin/empresa/consultas?paso=vencido']));
    fireEvent.click(vencido);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Paso vencido 3' }).getAttribute('aria-pressed')).toBe('false'));
  });

  it('sin los números (la base no tiene la función): los dos accesos, sin número; ninguna con pasos: no aparecen', () => {
    const { unmount } = render(<ConsultasView initialData={{ ...data([lead('l1', 'Ana')]), pasos: null }} initialTeam={TEAM} />);
    expect(screen.getByRole('button', { name: 'Paso vencido' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Para hoy' })).toBeTruthy();
    unmount();
    render(<ConsultasView initialData={data([lead('l1', 'Ana')])} initialTeam={TEAM} />);
    expect(screen.queryByRole('group', { name: 'Próximo paso' })).toBeNull();
  });

  it('con "Paso vencido" puesto, la que ya no tiene el paso vencido queda atenuada', () => {
    render(<ConsultasView
      initialData={{ ...data([lead('l1', 'Ana', { nextStepAt: '2020-01-01' }), lead('l2', 'Beto', { nextStepAt: '2999-01-01' })]), pasos: { vencido: 1, hoy: 0 } }}
      initialTeam={TEAM} initialFilters={{ ...DEFAULT_FILTERS_FOR_TEST, paso: 'vencido' }}
    />);
    expect(screen.getByText('Ana', { selector: 'span.font-semibold' }).closest('li')?.className).not.toContain('opacity-60');
    expect(screen.getByText('Beto').closest('li')?.className).toContain('opacity-60');
  });

  it('orden: sin elegir, el de la pestaña (Sin responder, más viejas primero; el resto, más recientes); elegido, se respeta', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(data([]))));
    render(<ConsultasView initialData={data([lead('l1', 'Ana')])} initialTeam={TEAM} />);
    const orden = () => (screen.getByRole('combobox', { name: 'Orden' }) as HTMLSelectElement).value;
    expect(orden()).toBe('recientes');
    fireEvent.click(screen.getByRole('radio', { name: /^Sin responder/ }));
    expect(orden()).toBe('viejas');
    await waitFor(() => expect(apiCalls()).toEqual(['/api/admin/empresa/consultas?status=nuevo']));
    fireEvent.change(screen.getByRole('combobox', { name: 'Orden' }), { target: { value: 'recientes' } });
    await waitFor(() => expect(apiCalls().at(-1)).toBe('/api/admin/empresa/consultas?status=nuevo&orden=recientes'));
    fireEvent.click(screen.getByRole('radio', { name: /^Todas/ }));
    expect(orden()).toBe('recientes');
  });

  describe('etapa 3', () => {
    const ANA = TEAM[0].userId;
    const patches = () => fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH').map((c) => [String(c[0]), JSON.parse(String((c[1] as RequestInit).body))]);

    it('la tarjeta muestra el responsable, "Sin responder" si pasó una semana y "Sin próximo paso" si la están trabajando', () => {
      const renderedAt = Date.parse('2026-12-20T12:00:00Z');
      render(<ConsultasView initialData={data([
        lead('l1', 'Vieja', { createdAt: '2026-12-01T12:00:00Z' }),
        lead('l2', 'Contactada', { status: 'contactado', assignedTo: ANA, message: 'Hola' }),
      ])} initialTeam={TEAM} renderedAt={renderedAt} />);
      const card = screen.getByText('Vieja').closest('li') as HTMLElement;
      expect(within(card).getByText('Sin responder')).toBeTruthy();
      expect(screen.getByText('hace 19 d').className).toContain('text-red-700');
      expect(screen.getByText('Sin asignar')).toBeTruthy();
      expect(screen.getAllByText('Ana').length).toBeGreaterThan(0);
      expect(screen.getByText('Sin próximo paso')).toBeTruthy();
      expect(screen.queryByText('“Hola”')).toBeNull();
    });

    it('j/k y las flechas del detalle pasan a la siguiente/anterior; escribiendo en un campo, j no navega', async () => {
      const push = vi.spyOn(window.history, 'pushState');
      searchString = 'consulta=l2';
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez'), lead('l2', 'Beto'), lead('l3', 'Caro')])} initialTeam={TEAM} />);
      // Las flechas van dos veces (arriba en el celular, en la cabecera en escritorio); el CSS muestra una.
      expect(screen.getAllByText('2 de 3')).toHaveLength(2);
      fireEvent.keyDown(document.body, { key: 'j' });
      await waitFor(() => expect(push).toHaveBeenLastCalledWith(null, '', '/admin/consultas?consulta=l3'));
      fireEvent.keyDown(document.body, { key: 'k' });
      await waitFor(() => expect(push).toHaveBeenLastCalledWith(null, '', '/admin/consultas?consulta=l1'));
      push.mockClear();
      fireEvent.keyDown(screen.getByLabelText('Buscar'), { key: 'j' });
      fireEvent.keyDown(document.body, { key: 'j', metaKey: true });
      await act(async () => {});
      expect(push).not.toHaveBeenCalled();
      fireEvent.click(screen.getAllByRole('button', { name: 'Consulta siguiente' })[0]);
      await waitFor(() => expect(push).toHaveBeenLastCalledWith(null, '', '/admin/consultas?consulta=l3'));
      push.mockRestore();
    });

    it('la flecha de anterior está apagada en la primera; la de siguiente, en la última si no hay más páginas', () => {
      searchString = 'consulta=l1';
      const { unmount } = render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez'), lead('l2', 'Beto')])} initialTeam={TEAM} />);
      for (const b of screen.getAllByRole('button', { name: 'Consulta anterior' })) expect((b as HTMLButtonElement).disabled).toBe(true);
      unmount();
      searchString = 'consulta=l2';
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez'), lead('l2', 'Beto')])} initialTeam={TEAM} />);
      for (const b of screen.getAllByRole('button', { name: 'Consulta siguiente' })) expect((b as HTMLButtonElement).disabled).toBe(true);
    });

    it('asignar varias: un PATCH por consulta con el responsable, y la tarjeta se actualiza', async () => {
      fetchMock.mockImplementation(async () => new Response('{}'));
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez'), lead('l2', 'Beto'), lead('l3', 'Caro')])} initialTeam={TEAM} />);
      fireEvent.click(screen.getByRole('button', { name: 'Seleccionar' }));
      fireEvent.click(screen.getByLabelText('Elegir Ana Pérez'));
      fireEvent.click(screen.getByLabelText('Elegir Caro'));
      expect(screen.getByText('2 elegidas')).toBeTruthy();
      fireEvent.change(screen.getByLabelText('Asignar a'), { target: { value: ANA } });
      await waitFor(() => expect(patches()).toHaveLength(2));
      expect(patches()).toEqual(expect.arrayContaining([['/api/admin/leads/l1', { assignedTo: ANA }], ['/api/admin/leads/l3', { assignedTo: ANA }]]));
      // Sale del modo selección y las dos muestran a Ana; Beto sigue sin asignar.
      await waitFor(() => expect(screen.getByRole('button', { name: 'Seleccionar' })).toBeTruthy());
      expect(screen.getAllByText('Ana')).toHaveLength(2);
      expect(screen.getAllByText('Sin asignar')).toHaveLength(1);
    });

    it('pasar varias a otra etapa: un PATCH por las que cambian, y se corrigen tarjetas, pestañas y título', async () => {
      fetchMock.mockImplementation(async () => new Response('{}'));
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez'), lead('l2', 'Beto', { status: 'contactado' }), lead('l3', 'Caro')], null, 3)} initialTeam={TEAM} />);
      fireEvent.click(screen.getByRole('button', { name: 'Seleccionar' }));
      fireEvent.click(screen.getByLabelText('Elegir todas'));
      fireEvent.change(screen.getByLabelText('Pasar a'), { target: { value: 'contactado' } });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Seleccionar' })).toBeTruthy());
      // Beto ya estaba en Contactado: no se toca.
      expect(patches()).toEqual(expect.arrayContaining([['/api/admin/leads/l1', { status: 'contactado' }], ['/api/admin/leads/l3', { status: 'contactado' }]]));
      expect(patches()).toHaveLength(2);
      expect(screen.getByRole('radio', { name: /^Contactados 2/ })).toBeTruthy(); // 0 + 2 (el fixture cuenta todas como nuevas)
      expect(screen.getByRole('radio', { name: /^Sin responder 1/ })).toBeTruthy();
      expect(screen.getByText('1 sin responder')).toBeTruthy();
      expect(screen.getAllByText('Contactado').length).toBe(3);
    });

    it('en Descartadas no se cambia la etapa de varias', () => {
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez', { discardedAt: '2026-12-10T00:00:00Z' })])} initialTeam={TEAM} initialFilters={{ ...DEFAULT_FILTERS_FOR_TEST, stage: 'descartadas' }} />);
      fireEvent.click(screen.getByRole('button', { name: 'Seleccionar' }));
      expect(screen.queryByLabelText('Pasar a')).toBeNull();
    });

    it('descartar varias pregunta, las saca de la lista y corrige los conteos; las que fallan quedan elegidas', async () => {
      confirmMock.mockResolvedValue(true);
      fetchMock.mockImplementation(async (url: string) => new Response('{}', { status: String(url).endsWith('/l2') ? 500 : 200 }));
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez'), lead('l2', 'Beto'), lead('l3', 'Caro')])} initialTeam={TEAM} />);
      fireEvent.click(screen.getByRole('button', { name: 'Seleccionar' }));
      fireEvent.click(screen.getByLabelText('Elegir todas'));
      fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
      await waitFor(() => expect(screen.getByRole('radio', { name: /^Descartadas 2/ })).toBeTruthy());
      expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Descartar 3 consultas' }));
      expect(patches().map((p) => p[1])).toEqual([{ discarded: true }, { discarded: true }, { discarded: true }]);
      expect(screen.queryByText('Ana Pérez')).toBeNull();
      expect(screen.queryByText('Caro')).toBeNull();
      expect((screen.getByLabelText('Elegir Beto') as HTMLInputElement).checked).toBe(true);
    });

    it('si no confirma, no descarta nada', async () => {
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez')])} initialTeam={TEAM} />);
      fireEvent.click(screen.getByRole('button', { name: 'Seleccionar' }));
      fireEvent.click(screen.getByLabelText('Elegir Ana Pérez'));
      fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
      await act(async () => {});
      expect(patches()).toEqual([]);
      expect(screen.getByText('Ana Pérez')).toBeTruthy();
    });

    it('en Descartadas la acción es Recuperar, sin preguntar', async () => {
      fetchMock.mockImplementation(async () => new Response('{}'));
      const d = { ...data([lead('l1', 'Ana Pérez', { discardedAt: '2026-12-10T00:00:00Z' })]), counts: { all: 0, nuevo: 0, contactado: 0, negociacion: 0, cerrado: 0, descartadas: 1 } };
      render(<ConsultasView initialData={d} initialTeam={TEAM} initialFilters={{ stage: 'descartadas', project: '', responsable: '', orden: '', q: '', paso: '' }} />);
      fireEvent.click(screen.getByRole('button', { name: 'Seleccionar' }));
      fireEvent.click(screen.getByLabelText('Elegir Ana Pérez'));
      fireEvent.click(screen.getByRole('button', { name: 'Recuperar' }));
      await waitFor(() => expect(patches()).toEqual([['/api/admin/leads/l1', { discarded: false }]]));
      expect(confirmMock).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByRole('radio', { name: /^Sin responder 1/ })).toBeTruthy());
    });

    it('detalle: WhatsApp a la vista y el resto en "Más"', async () => {
      searchString = 'consulta=l1';
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez', { phone: '+54 11 5555 0000', email: 'ana@mail.com' })])} initialTeam={TEAM} />);
      expect(screen.getByRole('link', { name: 'WhatsApp' })).toBeTruthy();
      expect(screen.queryByRole('menuitem', { name: 'Llamar' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Más' }));
      expect(await screen.findByRole('menuitem', { name: 'Llamar' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Escribir mail' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Abrir en el proyecto' })).toBeTruthy();
    });

    it('detalle sin teléfono: el principal es el mail', () => {
      searchString = 'consulta=l1';
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez', { email: 'ana@mail.com' })])} initialTeam={TEAM} />);
      expect(screen.getByRole('link', { name: 'Escribir mail' }).getAttribute('href')).toBe('mailto:ana@mail.com');
      expect(screen.queryByRole('link', { name: 'WhatsApp' })).toBeNull();
    });
  });

  describe('WhatsApp armado, la charla y "Mías"', () => {
    const ANA = TEAM[0].userId;
    const patches = () => fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH').map((c) => [String(c[0]), JSON.parse(String((c[1] as RequestInit).body))]);

    it('WhatsApp abre con el saludo escrito y, en una nueva, ofrece pasarla a Contactado', async () => {
      fetchMock.mockImplementation(async () => new Response('{}'));
      searchString = 'consulta=l1';
      render(<ConsultasView initialData={data([lead('l1', 'Lucía Fernández', { phone: '11 5555 0000', unitName: 'D2-A' })])} initialTeam={TEAM} />);
      const wa = screen.getByRole('link', { name: 'WhatsApp' });
      expect(decodeURIComponent(wa.getAttribute('href') ?? '')).toContain('?text=¡Hola Lucía! Te escribo por tu consulta sobre la unidad D2-A de Torre I.');
      expect(screen.queryByRole('status')).toBeNull();
      fireEvent.click(wa);
      expect(screen.getByRole('status').textContent).toContain('¿Ya le escribiste?');
      fireEvent.click(screen.getByRole('button', { name: 'Marcar como contactado' }));
      await waitFor(() => expect(patches()).toEqual([['/api/admin/leads/l1', { status: 'contactado' }]]));
      await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    });

    it('"Ahora no" cierra el aviso sin tocar nada; en una ya contactada no aparece', () => {
      searchString = 'consulta=l1';
      const { unmount } = render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez', { phone: '11 5555 0000' })])} initialTeam={TEAM} />);
      fireEvent.click(screen.getByRole('link', { name: 'WhatsApp' }));
      fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }));
      expect(screen.queryByRole('status')).toBeNull();
      unmount();
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez', { phone: '11 5555 0000', status: 'contactado' })])} initialTeam={TEAM} />);
      fireEvent.click(screen.getByRole('link', { name: 'WhatsApp' }));
      expect(screen.queryByRole('status')).toBeNull();
      expect(patches()).toEqual([]);
    });

    const charla = { conversacion: { id: 'c1', canal: 'whatsapp' }, mensajes: [
      { id: 'm1', autor: 'cliente', tipo: 'texto', cuerpo: '¿Tienen cochera?', enviado_at: '2026-12-09T10:00:00Z', orden_at: null, media_url: null },
      { id: 'm2', autor: 'bot', tipo: 'texto', cuerpo: 'Sí, la D2-A tiene una.', enviado_at: '2026-12-09T10:01:00Z', orden_at: null, media_url: null },
    ] };

    it('una nueva que vino del bot muestra la charla abierta, y "Responder" la abre en el proyecto', async () => {
      const { openProject } = await import('@/lib/open-project');
      fetchMock.mockImplementation(async () => new Response(JSON.stringify(charla)));
      searchString = 'consulta=l1';
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez', { conversationId: 'c1' })])} initialTeam={TEAM} />);
      expect(await screen.findByText('¿Tienen cochera?')).toBeTruthy();
      expect(screen.getByText('Sí, la D2-A tiene una.')).toBeTruthy();
      expect(fetchMock.mock.calls.map((c) => String(c[0]))).toContain('/api/admin/whatsapp-bot/conversaciones/c1');
      expect(screen.getAllByRole('heading').map((h) => h.textContent)).toContain('Charla por WhatsApp · 2 mensajes');
      fireEvent.click(screen.getByRole('button', { name: 'Responder' }));
      expect(openProject).toHaveBeenCalledWith('p1', '/admin/leads?tab=conversaciones&c=c1');
    });

    it('una ya trabajada trae la charla plegada: se pide recién al abrirla', async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ...charla, conversacion: { id: 'c1', canal: 'web' } })));
      searchString = 'consulta=l1';
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez', { conversationId: 'c1', status: 'contactado' })])} initialTeam={TEAM} />);
      await act(async () => {});
      expect(fetchMock.mock.calls.map((c) => String(c[0]))).not.toContain('/api/admin/whatsapp-bot/conversaciones/c1');
      fireEvent.click(screen.getByRole('button', { name: 'Ver la charla' }));
      expect(await screen.findByText('¿Tienen cochera?')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Responder' })).toBeNull(); // la del sitio no se responde
    });

    it('si la charla no carga, lo dice', async () => {
      fetchMock.mockImplementation(async () => new Response('{}', { status: 404 }));
      searchString = 'consulta=l1';
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez', { conversationId: 'c1' })])} initialTeam={TEAM} />);
      expect((await screen.findByRole('alert')).textContent).toBe('No se pudo cargar la charla.');
    });

    it('"Mías" pide las asignadas a quien mira, y otra vez todas al soltarlo', async () => {
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez')])} initialTeam={TEAM} meId={ANA} />);
      const mias = screen.getByRole('button', { name: 'Mías' });
      expect(mias.getAttribute('aria-pressed')).toBe('false');
      fireEvent.click(mias);
      await waitFor(() => expect(apiCalls()).toEqual([`/api/admin/empresa/consultas?responsable=${ANA}`]));
      expect(screen.getByRole('button', { name: 'Mías' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByRole('button', { name: 'Filtros' })).toBeTruthy(); // "Mías" no cuenta en Filtros
      fireEvent.click(screen.getByRole('button', { name: 'Mías' }));
      await waitFor(() => expect(apiCalls()).toHaveLength(2));
      expect(apiCalls()[1]).toBe('/api/admin/empresa/consultas');
    });

    it('sin "Mías" si quien mira no es del equipo (modo soporte)', () => {
      render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez')])} initialTeam={TEAM} meId="otra-persona" />);
      expect(screen.queryByRole('button', { name: 'Mías' })).toBeNull();
    });
  });

  it('la misma persona en varias consultas: marca en la lista y en el detalle las otras, que se abren', async () => {
    searchString = 'consulta=l1';
    const otra = lead('l7', 'Ana', { projectName: 'Torre II', unitName: '4B', status: 'contactado' });
    fetchMock.mockImplementation(async (url: string) => new Response(JSON.stringify(
      url.includes('relacionadas=l1') ? { leads: [otra] } : data([lead('l9', 'Nueva')]),
    )));
    render(<ConsultasView initialData={data([lead('l1', 'Ana', { repetidas: 1 }), lead('l2', 'Beto')])} initialTeam={TEAM} />);
    // La fila de Ana lleva la marca; la de Beto no (el total de la bandeja también dice "2 consultas").
    const filas = screen.getAllByRole('listitem');
    expect(filas.find((li) => li.textContent?.includes('Ana'))?.textContent).toContain('2 consultas');
    expect(filas.find((li) => li.textContent?.includes('Beto'))?.textContent).not.toContain('consultas');
    const otras = await screen.findByRole('region', { name: 'Otras consultas de esta persona' });
    expect(otras.textContent).toContain('Torre II · 4B');
    expect(otras.textContent).toContain('Contactado');
    const push = vi.spyOn(window.history, 'pushState');
    fireEvent.click(within(otras).getByRole('button'));
    await waitFor(() => expect(push).toHaveBeenCalledWith(null, '', expect.stringContaining('consulta=l7')));
    push.mockRestore();
  });

  it('sin repetidas no pide las otras consultas', async () => {
    searchString = 'consulta=l2';
    render(<ConsultasView initialData={data([lead('l2', 'Beto')])} initialTeam={TEAM} />);
    await act(async () => {});
    expect(apiCalls()).toEqual([]);
  });

  it('consultas que llegan: a los 30 s avisa "Llegaron 2 consultas nuevas" y al tocarlo recarga la bandeja', async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation(async (url: string) => new Response(JSON.stringify(
        url.includes('nuevas_desde=') ? { count: 2 } : { ...data([lead('l9', 'Nueva'), lead('l1', 'Ana')]), at: '2026-12-11T12:00:30.000Z' },
      )));
      render(<ConsultasView initialData={{ ...data([lead('l1', 'Ana')]), at: '2026-12-11T12:00:00.000Z' }} initialTeam={TEAM} initialFilters={{ ...DEFAULT_FILTERS_FOR_TEST, project: 'p1' }} />);
      expect(screen.queryByText(/consultas nuevas/)).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      expect(apiCalls()).toEqual(['/api/admin/empresa/consultas?nuevas_desde=2026-12-11T12%3A00%3A00.000Z&project=p1']);
      fireEvent.click(screen.getByRole('button', { name: 'Llegaron 2 consultas nuevas · Ver' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(apiCalls()[1]).toBe('/api/admin/empresa/consultas?project=p1');
      expect(screen.getAllByText('Nueva').length).toBeGreaterThan(0);
      expect(screen.queryByText(/consultas nuevas/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

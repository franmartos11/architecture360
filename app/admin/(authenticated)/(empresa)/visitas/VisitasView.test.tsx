// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const router = { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() };
let searchString = '';
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/visitas',
  useSearchParams: () => new URLSearchParams(searchString),
}));
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => vi.fn() }));
vi.mock('@/components/admin/ScheduleVisitSheet', () => ({ default: () => null }));
vi.mock('@/components/admin/Sheet', () => ({ default: () => null }));
vi.mock('@/lib/open-project', () => ({ openProject: vi.fn() }));

import VisitasView from './VisitasView';
import type { CompanyVisit, VisitasData } from '@/lib/company/visitas-data';

const NOW = new Date('2026-12-10T15:00:00Z');
const WEEK = 'desde=2026-12-07&hasta=2026-12-13';
const visit = (id: string, name: string): CompanyVisit => ({
  id, projectId: 'p1', projectName: 'Torre I', name, phone: null, start: '2026-12-10T14:00:00Z', end: '2026-12-10T14:30:00Z',
  status: 'agendada', notes: null, assignedTo: null, assignedName: null,
});
const data = (visits: CompanyVisit[]): VisitasData => ({ visits, projects: [{ id: 'p1', name: 'Torre I' }, { id: 'p2', name: 'Torre II' }] });
const NO_VISIT = [{ id: 'l1', projectId: 'p1', projectName: 'Torre I', name: 'Caro', phone: null, unitName: '3B', createdAt: '2026-12-01T10:00:00Z' }];

class RO { observe() {} unobserve() {} disconnect() {} }
let fetchMock: ReturnType<typeof vi.fn>;
const apiCalls = () => fetchMock.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  searchString = '';
  router.push.mockReset();
  fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('sin-visita') ? { leads: [] } : data([visit('v9', 'Otra')]))));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('ResizeObserver', RO);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('VisitasView', () => {
  it('con initialData pinta la semana y las consultas sin visita sin pedir nada al montar', async () => {
    render(<VisitasView initialData={data([visit('v1', 'Ana')])} initialNoVisit={NO_VISIT} initialQuery={WEEK} />);
    expect(screen.getByText('7 – 13 de diciembre 2026')).toBeTruthy();
    expect(screen.getAllByText('Ana').length).toBeGreaterThan(0);
    expect(screen.getByText('Caro')).toBeTruthy();
    await act(async () => {});
    expect(apiCalls()).toEqual([]);
  });

  it('?vista=lista con initialData de la lista: tampoco pide nada', async () => {
    searchString = 'vista=lista';
    render(<VisitasView initialData={data([visit('v1', 'Ana')])} initialNoVisit={[]} initialQuery="when=proximas" />);
    expect(screen.getByRole('heading', { name: 'Hoy' })).toBeTruthy();
    await act(async () => {});
    expect(apiCalls()).toEqual([]);
  });

  it('si "sin visita" no vino del servidor (null), la pide sola', async () => {
    render(<VisitasView initialData={data([])} initialNoVisit={null} initialQuery={WEEK} />);
    await waitFor(() => expect(apiCalls()).toEqual(['/api/admin/empresa/visitas/sin-visita']));
  });

  it('con initialError muestra el error con Reintentar, y Reintentar pide la agenda', async () => {
    render(<VisitasView initialData={null} initialError="No se pudieron cargar las visitas." initialNoVisit={[]} initialQuery={WEEK} />);
    expect(screen.getByRole('alert').textContent).toBe('No se pudieron cargar las visitas.');
    await act(async () => {});
    expect(apiCalls()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(apiCalls()).toEqual([`/api/admin/empresa/visitas?${WEEK}`]));
  });

  it('al cambiar el proyecto pide la agenda con ?project=', async () => {
    render(<VisitasView initialData={data([])} initialNoVisit={[]} initialQuery={WEEK} />);
    fireEvent.change(screen.getByLabelText('Proyecto'), { target: { value: 'p2' } });
    await waitFor(() => expect(apiCalls()).toEqual([`/api/admin/empresa/visitas?${WEEK}&project=p2`]));
  });

  it('si lo del servidor es de otra semana (p. ej. pasó la medianoche), la pide', async () => {
    render(<VisitasView initialData={data([])} initialNoVisit={[]} initialQuery="desde=2026-11-30&hasta=2026-12-06" />);
    await waitFor(() => expect(apiCalls()).toEqual([`/api/admin/empresa/visitas?${WEEK}`]));
  });

  it('cambiar de semana actualiza ?semana= sin volver a armar la página en el servidor', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    render(<VisitasView initialData={data([])} initialNoVisit={[]} initialQuery={WEEK} />);
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    expect(push).toHaveBeenCalledWith(null, '', '/admin/visitas?semana=2026-12-14');
    expect(router.push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it('un initialData nuevo (router.refresh) no pisa el proyecto elegido ni la agenda, ni vuelve a pedir', async () => {
    const { rerender } = render(<VisitasView initialData={data([visit('v1', 'Ana')])} initialNoVisit={NO_VISIT} initialQuery={WEEK} />);
    fireEvent.change(screen.getByLabelText('Proyecto'), { target: { value: 'p2' } });
    await waitFor(() => expect(apiCalls()).toHaveLength(1));
    await waitFor(() => expect(screen.getAllByText('Otra').length).toBeGreaterThan(0));
    rerender(<VisitasView initialData={data([visit('v2', 'Nadie')])} initialNoVisit={[]} initialQuery={WEEK} />);
    expect((screen.getByLabelText('Proyecto') as HTMLSelectElement).value).toBe('p2');
    expect(screen.queryByText('Nadie')).toBeNull();
    expect(screen.getByText('Caro')).toBeTruthy();
    expect(apiCalls()).toHaveLength(1);
  });

  it('página vieja (atrás/adelante): vuelve a pedir la agenda y las consultas sin visita, una vez', async () => {
    render(<VisitasView initialData={data([visit('v1', 'Ana')])} initialNoVisit={NO_VISIT} initialQuery={WEEK} renderedAt={NOW.getTime() - 60_000} />);
    await waitFor(() => expect(apiCalls()).toHaveLength(2));
    expect(apiCalls().sort()).toEqual(['/api/admin/empresa/visitas/sin-visita', `/api/admin/empresa/visitas?${WEEK}`]);
    await act(async () => {});
    expect(apiCalls()).toHaveLength(2);
  });

  it('recién armada en el servidor: no pide nada', async () => {
    render(<VisitasView initialData={data([visit('v1', 'Ana')])} initialNoVisit={NO_VISIT} initialQuery={WEEK} renderedAt={NOW.getTime() - 1_000} />);
    await act(async () => {});
    expect(apiCalls()).toEqual([]);
  });
});

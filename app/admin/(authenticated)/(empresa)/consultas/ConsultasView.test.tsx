// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  default: function FollowUp({ onDirtyChange, members, onStage }: { onDirtyChange?: (d: boolean) => void; members: { userId: string; label: string }[]; onStage: (s: string) => void }) {
    const [v, setV] = useState('');
    return (
      <div>
        <button type="button" onClick={() => onStage('contactado')}>Pasar a contactado</button>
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
  status: 'nuevo', createdAt: '2026-12-09T10:00:00Z', assignedTo: null, nextStep: null, nextStepAt: null, discardedAt: null, ...extra,
});
const data = (leads: CompanyLead[]): ConsultasData => ({
  leads,
  counts: { all: leads.length, nuevo: leads.length, contactado: 0, negociacion: 0, cerrado: 0, descartadas: 0 },
  truncated: false,
  projects: [{ id: 'p1', name: 'Torre I' }],
});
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
  it('con initialData pinta la bandeja y el equipo sin pedir nada al montar', async () => {
    searchString = 'consulta=l1';
    render(<ConsultasView initialData={data([lead('l1', 'Ana Pérez')])} initialTeam={TEAM} />);
    expect(screen.getAllByText('Ana Pérez').length).toBeGreaterThan(0);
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
    render(<ConsultasView initialData={data([])} initialTeam={TEAM} initialFilters={{ stage: 'nuevo', project: 'p1', responsable: 'sin', orden: 'recientes', q: 'ana' }} />);
    expect((screen.getByLabelText('Responsable') as HTMLSelectElement).value).toBe('sin');
    expect((screen.getByLabelText('Proyecto') as HTMLSelectElement).value).toBe('p1');
    expect((screen.getByLabelText('Orden') as HTMLSelectElement).value).toBe('recientes');
    expect((screen.getByLabelText('Buscar') as HTMLInputElement).value).toBe('ana');
    expect(screen.getByRole('radio', { name: /^Nuevos/ }).getAttribute('aria-checked')).toBe('true');
    await new Promise((r) => setTimeout(r, 350)); // pasa la espera del buscador
    expect(apiCalls()).toEqual([]);
  });

  it('al cambiar un filtro pide la bandeja con ese filtro', async () => {
    render(<ConsultasView initialData={data([lead('l1', 'Ana')])} initialTeam={TEAM} />);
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
    render(<ConsultasView initialData={data([lead('l1', 'Ana')])} initialTeam={TEAM} initialFilters={{ stage: 'all', project: 'p1', responsable: '', orden: 'viejas', q: '' }} renderedAt={Date.now() - 60_000} />);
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
      expect(screen.getByText('2 d')).toBeTruthy();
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
});

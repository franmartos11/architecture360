// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const toast = vi.fn();
const confirm = vi.fn();
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toast }));
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => confirm }));
// El número de "sin contactar" del menú se pide solo con este aviso (no router.refresh).
const notify = vi.hoisted(() => vi.fn());
vi.mock('@/lib/leads-events', () => ({ notifyLeadsChanged: notify }));

import LeadFollowUp, { type FollowUpLead } from './LeadFollowUp';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const members = [{ userId: UUID_A, label: 'Ana Gestora' }];

const lead: FollowUpLead = {
  id: 'l1', projectId: 'p1', name: 'Juan', email: 'j@x.com', phone: '1155', unitId: 'u1', unitName: 'D2-A',
  status: 'contactado', assignedTo: null, nextStep: null, nextStepAt: null,
};

type Call = { url: string; method: string; body: unknown };
let calls: Call[];
let unitStatus = 'available';

function stubFetch(over: (url: string, method: string, body: unknown) => Response | undefined = () => undefined) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    const o = over(url, method, body);
    if (o) return o;
    if (url.includes('/eventos') && method === 'GET') {
      return new Response(JSON.stringify({ events: [
        { id: 'e1', kind: 'nota', body: 'Nota vieja', created_at: '2026-12-02T10:00:00Z', user_id: null, synthetic: false },
        { id: 'arrival', kind: 'llegada', body: 'Llegó por el chat del sitio', created_at: '2026-12-01T10:00:00Z', user_id: null, synthetic: true },
      ] }));
    }
    if (url.includes('/eventos') && method === 'POST') {
      return new Response(JSON.stringify({ event: { id: 'e2', kind: 'nota', body: (body as { body: string }).body, created_at: '2026-12-03T10:00:00Z', user_id: null, synthetic: false } }), { status: 201 });
    }
    if (url.startsWith('/api/admin/units/') && method === 'GET') return new Response(JSON.stringify({ id: 'u1', code: 'D2-A', status: unitStatus }));
    if (url.startsWith('/api/admin/units/') && method === 'PATCH') return new Response(JSON.stringify({ id: 'u1', status: 'sold' }));
    if (url.startsWith('/api/admin/leads/') && method === 'PATCH') {
      const b = body as Record<string, unknown>;
      return new Response(JSON.stringify({
        id: 'l1', status: 'contactado', name: 'Juan', email: 'j@x.com', phone: '1155', unit_id: 'u1', unit_name: 'D2-A',
        assigned_to: 'assignedTo' in b ? b.assignedTo : null,
        next_step: 'nextStep' in b ? `${b.nextStep}!` : null,
        next_step_at: 'nextStepAt' in b ? b.nextStepAt : null,
      }));
    }
    return new Response('{}', { status: 404 });
  }));
}

function setup(props: Partial<React.ComponentProps<typeof LeadFollowUp>> = {}) {
  const onUpdated = vi.fn();
  const onStage = vi.fn(async () => true);
  const onDiscardChange = vi.fn();
  render(<LeadFollowUp lead={lead} discarded={false} members={members} stageSaving={false} onStage={onStage} onUpdated={onUpdated} onDiscardChange={onDiscardChange} {...props} />);
  return { onUpdated, onStage, onDiscardChange };
}

beforeEach(() => { unitStatus = 'available'; confirm.mockReset(); notify.mockClear(); stubFetch(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toast.mockClear(); });

describe('LeadFollowUp', () => {
  it('etapa nuevo como "Sin responder", teléfono legible y actividad antes que unidad y contacto', async () => {
    setup({ lead: { ...lead, status: 'nuevo', phone: '5491122334455' } });
    expect(screen.getByRole('button', { name: /Sin responder/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('+54 9 11 2233-4455')).toBeTruthy();
    await screen.findByText('Nota vieja');
    const order = ['Seguimiento', 'Actividad', 'Unidad', 'Datos de contacto'].map((n) => screen.getByRole('region', { name: n }));
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Lo que pasó, antes de la caja de nota.
    expect(screen.getByText('Nota vieja').compareDocumentPosition(screen.getByPlaceholderText(/Escribí una nota/)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('actividad larga: las 5 últimas y "Ver las N anteriores"', async () => {
    stubFetch((url, method) => (url.includes('/eventos') && method === 'GET'
      ? new Response(JSON.stringify({ events: Array.from({ length: 7 }, (_, i) => ({ id: `e${i}`, kind: 'nota', body: `Nota ${i}`, created_at: '2026-12-02T10:00:00Z', user_id: null })) }))
      : undefined));
    setup();
    await screen.findByText('Nota 4');
    expect(screen.queryByText('Nota 5')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ver las 2 anteriores' }));
    expect(screen.getByText('Nota 6')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ver menos' }));
    expect(screen.queryByText('Nota 6')).toBeNull();
  });

  it('guarda próximo paso y fecha con PATCH y muestra lo que devuelve el servidor', async () => {
    const { onUpdated } = setup();
    fireEvent.change(screen.getByLabelText('Próximo paso'), { target: { value: 'Mandar planos' } });
    fireEvent.change(screen.getByLabelText('Para el'), { target: { value: '2026-12-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar seguimiento' }));
    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    const c = calls.find((x) => x.method === 'PATCH' && x.url === '/api/admin/leads/l1');
    expect(c?.body).toEqual({ nextStep: 'Mandar planos', nextStepAt: '2026-12-15' });
    expect(onUpdated.mock.calls[0][0]).toMatchObject({ nextStep: 'Mandar planos!', nextStepAt: '2026-12-15' });
  });

  it('cambiar el responsable guarda al instante; "Sin asignar" manda null', async () => {
    const { onUpdated } = setup({ lead: { ...lead, assignedTo: UUID_A } });
    fireEvent.change(screen.getByLabelText('Responsable'), { target: { value: '' } });
    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    expect(calls.find((x) => x.method === 'PATCH')?.body).toEqual({ assignedTo: null });
  });

  it('ofrece solo los miembros recibidos más "Sin asignar"', () => {
    setup();
    const opts = Array.from((screen.getByLabelText('Responsable') as HTMLSelectElement).options).map((o) => o.text);
    expect(opts).toEqual(['Sin asignar', 'Ana Gestora']);
  });

  it('Venta cerrada con unidad sin vender: confirma y marca vendida', async () => {
    confirm.mockResolvedValue(true);
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Venta cerrada/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0].message).toBe('¿Marcar D2-A como vendida?');
    await waitFor(() => expect(calls.some((x) => x.url === '/api/admin/units/u1' && x.method === 'PATCH')).toBe(true));
    expect(calls.find((x) => x.url === '/api/admin/units/u1' && x.method === 'PATCH')?.body).toEqual({ status: 'sold' });
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('D2-A'));
  });

  it('si decís que no, no toca la unidad', async () => {
    confirm.mockResolvedValue(false);
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Venta cerrada/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.some((x) => x.url === '/api/admin/units/u1' && x.method === 'PATCH')).toBe(false);
  });

  it('si la unidad ya está vendida no pregunta', async () => {
    unitStatus = 'sold';
    const { onStage } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Venta cerrada/ }));
    await waitFor(() => expect(onStage).toHaveBeenCalledWith('cerrado'));
    await waitFor(() => expect(calls.some((x) => x.url === '/api/admin/units/u1' && x.method === 'GET')).toBe(true));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('si el cambio de etapa falla, no ofrece marcar la unidad', async () => {
    const { onStage } = setup({ onStage: vi.fn(async () => false) });
    void onStage;
    fireEvent.click(screen.getByRole('button', { name: /Venta cerrada/ }));
    await new Promise((r) => setTimeout(r, 20));
    expect(confirm).not.toHaveBeenCalled();
    expect(calls.some((x) => x.url.startsWith('/api/admin/units/'))).toBe(false);
  });

  it('sin unidad no pregunta nada', async () => {
    setup({ lead: { ...lead, unitId: null, unitName: null } });
    fireEvent.click(screen.getByRole('button', { name: /Venta cerrada/ }));
    await new Promise((r) => setTimeout(r, 20));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('la actividad va del más nuevo al más viejo y la nota nueva queda arriba', async () => {
    setup();
    await screen.findByText('Nota vieja');
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'Llamar el lunes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar nota' }));
    await screen.findByText('Llamar el lunes');
    const items = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(items[0]).toContain('Llamar el lunes');
    expect(items[1]).toContain('Nota vieja');
    expect(items[2]).toContain('Llegó por el chat del sitio');
    expect((screen.getByLabelText('Nota') as HTMLTextAreaElement).value).toBe('');
  });

  it('Descartar pide confirmación; Recuperar no', async () => {
    confirm.mockResolvedValue(true);
    const { onDiscardChange } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar consulta' }));
    await waitFor(() => expect(onDiscardChange).toHaveBeenCalledWith(true));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(calls.find((x) => x.method === 'PATCH')?.body).toEqual({ discarded: true });
    // El número de la barra (layout del servidor) se actualiza.
    expect(notify).toHaveBeenCalledTimes(1);
    cleanup();
    confirm.mockClear();
    const r = setup({ discarded: true });
    fireEvent.click(screen.getByRole('button', { name: 'Recuperar consulta' }));
    await waitFor(() => expect(r.onDiscardChange).toHaveBeenCalledWith(false));
    expect(confirm).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('si descartar falla no refresca la barra', async () => {
    confirm.mockResolvedValue(true);
    stubFetch((url, method) => (url.startsWith('/api/admin/leads/') && method === 'PATCH' ? new Response('{}', { status: 500 }) : undefined));
    const { onDiscardChange } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar consulta' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('No se pudo descartar la consulta.', 'error'));
    expect(onDiscardChange).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('guardar el próximo paso no refresca la barra (no cambia el número)', async () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText('Ej.: mandar planos y precios'), { target: { value: 'Llamar' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar seguimiento/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Seguimiento guardado.'));
    expect(notify).not.toHaveBeenCalled();
  });

  it('avisa cuando hay cambios sin guardar y vuelve a limpio al guardar', async () => {
    const onDirtyChange = vi.fn();
    setup({ onDirtyChange });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByLabelText('Próximo paso'), { target: { value: 'Llamar' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.change(screen.getByLabelText('Próximo paso'), { target: { value: '' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'algo' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it('descartar con cambios sin guardar pregunta primero y, si decís que no, no descarta', async () => {
    confirm.mockResolvedValue(false);
    const { onDiscardChange } = setup();
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'algo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Descartar consulta' }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0].message).toBe('Tenés cambios sin guardar. ¿Descartarlos?');
    await new Promise((r) => setTimeout(r, 20));
    expect(onDiscardChange).not.toHaveBeenCalled();
    expect(calls.some((x) => x.method === 'PATCH')).toBe(false);
  });

  it('mientras se guarda el próximo paso los campos quedan bloqueados', async () => {
    let release: () => void = () => {};
    stubFetch((url, method) => (method === 'PATCH' && url === '/api/admin/leads/l1'
      ? new Promise<Response>((r) => { release = () => r(new Response(JSON.stringify({ id: 'l1', status: 'contactado', next_step: 'X', next_step_at: null }))); }) as unknown as Response
      : undefined));
    setup();
    fireEvent.change(screen.getByLabelText('Próximo paso'), { target: { value: 'X' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar seguimiento' }));
    await waitFor(() => expect((screen.getByLabelText('Próximo paso') as HTMLInputElement).disabled).toBe(true));
    release();
    await waitFor(() => expect((screen.getByLabelText('Próximo paso') as HTMLInputElement).disabled).toBe(false));
  });
});

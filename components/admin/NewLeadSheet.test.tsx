// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const toast = vi.fn();
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toast }));
// El número de "sin contactar" del menú se pide solo con este aviso (no router.refresh).
const notify = vi.hoisted(() => vi.fn());
vi.mock('@/lib/leads-events', () => ({ notifyLeadsChanged: notify }));
vi.mock('@/components/ui/ModalPortal', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import NewLeadSheet from './NewLeadSheet';

const projects = [{ id: 'p1', name: 'Duplex' }, { id: 'p2', name: 'Torre' }];
let calls: { url: string; method: string; body: unknown }[];

beforeEach(() => {
  calls = [];
  notify.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.startsWith('/api/admin/units')) return new Response(JSON.stringify([{ id: 'u1', code: 'D2-A', status: 'available', building_name: 'Bloque 1' }]));
    return new Response(JSON.stringify({ id: 'new1' }), { status: 201 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toast.mockClear(); });

const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Cargar consulta' }));

describe('NewLeadSheet', () => {
  it('pide proyecto y nombre antes de mandar', async () => {
    const onCreated = vi.fn();
    render(<NewLeadSheet open projects={projects} onClose={() => {}} onCreated={onCreated} />);
    submit();
    expect(await screen.findByText('Elegí un proyecto.')).toBeTruthy();
    expect(screen.getByText('Poné el nombre.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(onCreated).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('valida el mail', async () => {
    render(<NewLeadSheet open projects={projects} onClose={() => {}} onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Proyecto/), { target: { value: 'p1' } });
    fireEvent.change(screen.getByLabelText(/Nombre/), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('Mail'), { target: { value: 'nope' } });
    submit();
    expect(await screen.findByText('Revisá el mail.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('manda el alta y avisa el id nuevo; la unidad se filtra por proyecto', async () => {
    const onCreated = vi.fn();
    render(<NewLeadSheet open projects={projects} onClose={() => {}} onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText(/Proyecto/), { target: { value: 'p1' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/units?projectId=p1')).toBe(true));
    await screen.findByRole('option', { name: /D2-A/ });
    fireEvent.change(screen.getByLabelText(/Nombre/), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('Unidad'), { target: { value: 'u1' } });
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'Vino al local' } });
    submit();
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new1'));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.url).toBe('/api/admin/empresa/consultas/nueva');
    expect(post?.body).toEqual({ projectId: 'p1', name: 'Ana', phone: '', email: '', unitId: 'u1', note: 'Vino al local' });
    // Una consulta nueva suma al número de la barra.
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

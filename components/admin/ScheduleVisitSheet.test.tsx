// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const toast = vi.fn();
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toast }));
// El número de "sin contactar" del menú se pide solo con este aviso (no router.refresh).
const notify = vi.hoisted(() => vi.fn());
vi.mock('@/lib/leads-events', () => ({ notifyLeadsChanged: notify }));
vi.mock('@/components/ui/ModalPortal', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import ScheduleVisitSheet from './ScheduleVisitSheet';

const projects = [{ id: 'p1', name: 'Duplex' }, { id: 'p2', name: 'Torre' }];
const candidate = { id: 'l2', projectId: 'p2', projectName: 'Torre', name: 'Beto', phone: '1166', unitName: 'T-3' };
let calls: { url: string; method: string; body: unknown }[];

beforeEach(() => {
  calls = [];
  notify.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.includes('/sin-visita')) return new Response(JSON.stringify({ leads: [candidate] }));
    if (url.includes('/horarios')) return new Response(JSON.stringify({ slots: [{ time: '10:00', taken: false }, { time: '10:30', taken: true }] }));
    if (url === '/api/admin/empresa/equipo') return new Response(JSON.stringify({ members: [{ userId: 'u9', name: 'Ana Gestora', role: 'gestor' }] }));
    return new Response(JSON.stringify({ id: 'v1' }), { status: 201 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toast.mockClear(); });

describe('ScheduleVisitSheet', () => {
  it('una consulta completa nombre, teléfono y unidad, y fija el proyecto', async () => {
    render(<ScheduleVisitSheet open projects={projects} onClose={() => {}} onScheduled={() => {}} />);
    await screen.findByRole('option', { name: /Beto/ });
    fireEvent.change(screen.getByLabelText('Consulta'), { target: { value: 'l2' } });
    expect((screen.getByLabelText(/Nombre/) as HTMLInputElement).value).toBe('Beto');
    expect((screen.getByLabelText('Teléfono') as HTMLInputElement).value).toBe('1166');
    expect(screen.getByText('T-3')).toBeTruthy();
    const project = screen.getByLabelText(/Proyecto/) as HTMLSelectElement;
    expect(project.value).toBe('p2');
    expect(project.disabled).toBe(true);
  });

  it('con una consulta recibida ya viene completo', () => {
    render(<ScheduleVisitSheet open projects={projects} lead={candidate} onClose={() => {}} onScheduled={() => {}} />);
    expect((screen.getByLabelText(/Nombre/) as HTMLInputElement).value).toBe('Beto');
    expect((screen.getByLabelText('Consulta') as HTMLSelectElement).value).toBe('l2');
  });

  it('pide proyecto, nombre y día antes de mandar', async () => {
    const onScheduled = vi.fn();
    render(<ScheduleVisitSheet open projects={projects} onClose={() => {}} onScheduled={onScheduled} />);
    fireEvent.click(screen.getByRole('button', { name: 'Agendar' }));
    expect(await screen.findByText('Elegí un proyecto.')).toBeTruthy();
    expect(screen.getByText('Poné el nombre.')).toBeTruthy();
    expect(screen.getByText('Elegí el día.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(onScheduled).not.toHaveBeenCalled();
  });

  it('agenda con la consulta, avisa y refresca', async () => {
    const onScheduled = vi.fn();
    render(<ScheduleVisitSheet open projects={projects} lead={candidate} onClose={() => {}} onScheduled={onScheduled} />);
    fireEvent.change(screen.getByLabelText(/Día/), { target: { value: '2099-01-05' } });
    await waitFor(() => expect(screen.getByRole('option', { name: '10:00' })).toBeTruthy());
    expect((screen.getByRole('option', { name: '10:30 (ocupado)' }) as HTMLOptionElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Hora/), { target: { value: '10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agendar' }));
    await waitFor(() => expect(onScheduled).toHaveBeenCalled());
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.body).toMatchObject({ projectId: 'p2', leadId: 'l2', name: 'Beto', date: '2099-01-05', time: '10:00', minutes: 30 });
    expect(toast).toHaveBeenCalledWith('Visita agendada.');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('"Quién acompaña" sale del equipo de la empresa con la que se trabaja (también en soporte)', async () => {
    render(<ScheduleVisitSheet open projects={projects} onClose={() => {}} onScheduled={() => {}} />);
    expect(await screen.findByRole('option', { name: 'Ana Gestora' })).toBeTruthy();
    expect(calls.some((c) => c.url === '/api/admin/empresa/equipo')).toBe(true);
    expect(calls.some((c) => c.url === '/api/admin/empresa')).toBe(false);
  });
});

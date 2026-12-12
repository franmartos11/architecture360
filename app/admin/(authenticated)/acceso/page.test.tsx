// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { signOut: vi.fn() } }) }));
const hardNavigate = vi.fn();
vi.mock('@/lib/hard-navigate', () => ({ hardNavigate: (u: string) => hardNavigate(u) }));
vi.mock('@/lib/landing', () => ({ whatsappVentasHref: () => 'https://wa.me/5491100000000?text=hola' }));
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,AAAA') } }));

import AccesoPage from './page';

const WA = 'https://wa.me/5491111111111?text=Mi%20c%C3%B3digo%20de%20Atrium%20es%20482131';
const future = () => new Date(Date.now() + 30 * 60_000).toISOString();

type Body = Record<string, unknown>;
let getBody: Body;
let postRes: { status: number; body: Body };
let patchRes: { status: number; body: Body };
const calls: string[] = [];

function setup() {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url === '/api/admin/acceso/prueba') {
      const r = init?.method === 'PATCH' ? patchRes : postRes;
      return { ok: r.status < 300, status: r.status, json: async () => r.body };
    }
    return { ok: true, status: 200, json: async () => getBody };
  }));
}

const none = (extra: Body = {}): Body => ({ state: 'none', company: null, invitations: [], trial: null, ...extra });

beforeEach(() => {
  calls.length = 0;
  hardNavigate.mockClear();
  getBody = none();
  postRes = { status: 201, body: { code: '482131', expiresAt: future(), waLink: WA } };
  patchRes = { status: 200, body: { ok: true } };
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  setup();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

async function startTrial() {
  render(<AccesoPage />);
  await screen.findByText('Empezá tu prueba');
  fireEvent.change(screen.getByLabelText('Nombre de la empresa'), { target: { value: 'Rincones SA' } });
  fireEvent.change(screen.getByLabelText('Tu nombre'), { target: { value: 'Ana' } });
  fireEvent.click(screen.getByRole('button', { name: 'Seguir' }));
}

describe('Acceso: empezá tu prueba', () => {
  it('sin empresa ni invitaciones muestra el paso 1', async () => {
    render(<AccesoPage />);
    expect(await screen.findByText('Empezá tu prueba')).toBeTruthy();
    expect(screen.getByLabelText('Nombre de la empresa')).toBeTruthy();
    expect(screen.getByLabelText('Tu nombre')).toBeTruthy();
    expect(screen.queryByText(/Pedí acceso/)).toBeNull();
  });

  it('después de Seguir muestra Abrir WhatsApp con el waLink y la espera', async () => {
    await startTrial();
    const link = await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    expect(link.getAttribute('href')).toBe(WA);
    expect(screen.getByText('Esperando tu mensaje…')).toBeTruthy();
    const post = (fetch as ReturnType<typeof vi.fn>).mock.calls.find((c) => c[0] === '/api/admin/acceso/prueba');
    expect(JSON.parse(post![1].body)).toEqual({ companyName: 'Rincones SA', contactName: 'Ana' });
  });

  it('navega al panel cuando el GET pasa a trial', async () => {
    await startTrial();
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    getBody = { state: 'trial', company: { name: 'Rincones SA' }, invitations: [], trial: null };
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith('/admin/proyectos'));
  });

  it('con numero_usado muestra el aviso y el link de ventas', async () => {
    await startTrial();
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    getBody = none({ trial: { code: '482131', expiresAt: future(), waLink: WA, result: 'numero_usado' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(await screen.findByText('Este número ya usó la prueba')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Escribinos/ }).getAttribute('href')).toContain('wa.me/5491100000000');
  });

  it('retoma el paso 2 si el GET ya trae un código vigente', async () => {
    getBody = none({ trial: { code: '482131', expiresAt: future(), waLink: WA, result: null } });
    render(<AccesoPage />);
    expect((await screen.findByRole('link', { name: 'Abrir WhatsApp' })).getAttribute('href')).toBe(WA);
  });

  it('el código vence: avisa, deja de consultar y permite pedir otro', async () => {
    await startTrial();
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    getBody = none();
    await act(async () => { await vi.advanceTimersByTimeAsync(31 * 60_000); });
    expect(await screen.findByText('El código venció')).toBeTruthy();
    const n = calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(calls.length).toBe(n);
    fireEvent.click(screen.getByRole('button', { name: 'Pedir otro' }));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Abrir WhatsApp' })).toBeTruthy());
  });

  it('Pedir otro tras retomar un código vencido vuelve al paso 1 sin POST vacío', async () => {
    getBody = none({ trial: { code: '482131', expiresAt: future(), waLink: WA, result: null } });
    render(<AccesoPage />);
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    getBody = none();
    await act(async () => { await vi.advanceTimersByTimeAsync(31 * 60_000); });
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir otro' }));
    expect(screen.getByLabelText('Nombre de la empresa')).toBeTruthy();
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual([]);
  });

  it('el QR se genera una sola vez aunque haya varias consultas', async () => {
    const QR = (await import('qrcode')).default as unknown as { toDataURL: ReturnType<typeof vi.fn> };
    QR.toDataURL.mockClear();
    getBody = none({ trial: { code: '482131', expiresAt: future(), waLink: WA, result: null } });
    render(<AccesoPage />);
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(QR.toDataURL).toHaveBeenCalledTimes(1);
  });

  it('Cambiar el nombre vuelve al paso 1 sin borrar el código', async () => {
    await startTrial();
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar el nombre' }));
    expect(screen.getByLabelText('Nombre de la empresa')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir' }));
    expect((await screen.findByRole('link', { name: 'Abrir WhatsApp' })).getAttribute('href')).toBe(WA);
    // Sin cambios en los nombres: ni PATCH ni otro POST.
    expect(calls.filter((c) => c.startsWith('PATCH') || c.startsWith('POST'))).toEqual(['POST /api/admin/acceso/prueba']);
  });

  it('Cambiar el nombre con nombres nuevos: PATCH con los nombres, mismo código y sin POST nuevo', async () => {
    await startTrial();
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar el nombre' }));
    fireEvent.change(screen.getByLabelText('Nombre de la empresa'), { target: { value: 'Rincones del Sur SA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Seguir' }));
    expect((await screen.findByRole('link', { name: 'Abrir WhatsApp' })).getAttribute('href')).toBe(WA);
    expect(calls.filter((c) => c.startsWith('PATCH') || c.startsWith('POST'))).toEqual([
      'POST /api/admin/acceso/prueba',
      'PATCH /api/admin/acceso/prueba',
    ]);
    const patch = (fetch as ReturnType<typeof vi.fn>).mock.calls.find((c) => c[1]?.method === 'PATCH');
    expect(JSON.parse(patch![1].body)).toEqual({ companyName: 'Rincones del Sur SA', contactName: 'Ana' });
  });

  it('Cambiar el nombre tras retomar el código del GET: los nombres se mandan por PATCH', async () => {
    getBody = none({ trial: { code: '482131', expiresAt: future(), waLink: WA, result: null } });
    render(<AccesoPage />);
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar el nombre' }));
    fireEvent.change(screen.getByLabelText('Nombre de la empresa'), { target: { value: 'Rincones SA' } });
    fireEvent.change(screen.getByLabelText('Tu nombre'), { target: { value: 'Ana' } });
    fireEvent.click(screen.getByRole('button', { name: 'Seguir' }));
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    expect(calls.filter((c) => c.startsWith('PATCH') || c.startsWith('POST'))).toEqual(['PATCH /api/admin/acceso/prueba']);
  });

  it('si el PATCH falla, muestra el error y se queda en el paso 1', async () => {
    patchRes = { status: 404, body: { error: 'El código venció. Pedí otro.' } };
    await startTrial();
    await screen.findByRole('link', { name: 'Abrir WhatsApp' });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar el nombre' }));
    fireEvent.change(screen.getByLabelText('Tu nombre'), { target: { value: 'Ana María' } });
    fireEvent.click(screen.getByRole('button', { name: 'Seguir' }));
    expect(await screen.findByText('El código venció. Pedí otro.')).toBeTruthy();
    expect(screen.getByLabelText('Nombre de la empresa')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Abrir WhatsApp' })).toBeNull();
  });

  it('si el POST da 503 muestra el error y el link de ventas', async () => {
    postRes = { status: 503, body: { error: 'La verificación no está disponible.' } };
    await startTrial();
    expect(await screen.findByText('La verificación no está disponible.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Escribinos/ })).toBeTruthy();
  });

  it('con pending sigue la tarjeta de espera y no se ofrece la prueba', async () => {
    getBody = { state: 'pending', company: { name: 'Vieja SA' }, invitations: [], trial: null };
    render(<AccesoPage />);
    expect(await screen.findByText('Tu empresa está esperando aprobación')).toBeTruthy();
    expect(screen.queryByText('Empezá tu prueba')).toBeNull();
  });

  it('con invitaciones no aparece la prueba', async () => {
    getBody = none({ invitations: [{ id: 'i1', companyName: 'Otra SA', role: 'admin' }] });
    render(<AccesoPage />);
    expect(await screen.findByText('Te invitaron a sumarte')).toBeTruthy();
    expect(screen.queryByText('Empezá tu prueba')).toBeNull();
  });

  it.each(['approved', 'trial', 'trial_expired'])('con %s redirige al panel', async (state) => {
    getBody = { state, company: { name: 'X' }, invitations: [], trial: null };
    render(<AccesoPage />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(hardNavigate).toHaveBeenCalledWith('/admin/proyectos');
  });
});

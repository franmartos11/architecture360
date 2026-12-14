// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const toast = vi.fn();
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toast }));

import BotonConsulta from './BotonConsulta';
import { stubLayout } from './test-layout';

stubLayout(); // SegmentedTabs mide con ResizeObserver, que jsdom no trae

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toast.mockClear();
});

type Bot = { estado: string; numero: string | null } | null;

/** fetch falso: el GET del bot devuelve `bot`; los PATCH, `patchOk`. */
function stubFetch(bot: Bot, patchOk = true) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    if (!init || init.method === undefined || init.method === 'GET') {
      return new Response(JSON.stringify({ bot, puenteVivo: true }));
    }
    return new Response(JSON.stringify(patchOk ? { ok: true } : { error: 'x' }), { status: patchOk ? 200 : 500 });
  });
  vi.stubGlobal('fetch', f);
  return f;
}
const patches = (f: ReturnType<typeof stubFetch>) =>
  f.mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'PATCH').map(c => ({
    url: c[0] as string,
    body: JSON.parse(String((c[1] as RequestInit).body)),
  }));

const props = { projectId: 'p1', modo: 'formulario' as const, origen: 'bot' as const, manual: null, puede: true };

describe('BotonConsulta', () => {
  it('muestra Formulario y WhatsApp directo, con el modo guardado elegido', () => {
    stubFetch(null);
    render(<BotonConsulta {...props} />);
    expect(screen.getByRole('radio', { name: 'Formulario' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'WhatsApp directo' }).getAttribute('aria-checked')).toBe('false');
  });

  it('elegir WhatsApp directo guarda el modo', async () => {
    const f = stubFetch(null);
    render(<BotonConsulta {...props} />);
    fireEvent.click(screen.getByRole('radio', { name: 'WhatsApp directo' }));
    await waitFor(() => expect(patches(f)).toHaveLength(1));
    expect(patches(f)[0]).toEqual({ url: '/api/admin/project?projectId=p1', body: { contactoModo: 'whatsapp' } });
  });

  it('sin bot conectado: "Usar el del bot" deshabilitado, con aviso', async () => {
    stubFetch({ estado: 'desconectado', numero: null });
    render(<BotonConsulta {...props} />);
    expect(await screen.findByText('Conectá el bot en Leads → Bot de WhatsApp para usar su número.')).toBeTruthy();
    expect((screen.getByRole('radio', { name: /Usar el del bot/ }) as HTMLInputElement).disabled).toBe(true);
  });

  it('con el bot conectado: la opción se habilita y muestra su número', async () => {
    stubFetch({ estado: 'conectado', numero: '5493514556677' });
    render(<BotonConsulta {...props} />);
    await waitFor(() => expect((screen.getByRole('radio', { name: /Usar el del bot/ }) as HTMLInputElement).disabled).toBe(false));
    expect(screen.getByText(/5493514556677/)).toBeTruthy();
  });

  it('otro número: al salir del campo guarda el origen manual y el número', async () => {
    const f = stubFetch(null);
    render(<BotonConsulta {...props} />);
    const campo = screen.getByLabelText('Número de WhatsApp');
    fireEvent.change(campo, { target: { value: '+54 9 351 455-6677' } });
    fireEvent.blur(campo);
    await waitFor(() => expect(patches(f)).toHaveLength(1));
    expect(patches(f)[0].body).toEqual({ contactoWhatsappOrigen: 'manual', contactoWhatsappManual: '+54 9 351 455-6677' });
  });

  it('entrar y salir del campo sin cambiar nada no guarda ni cambia el origen', async () => {
    const f = stubFetch({ estado: 'conectado', numero: '5493514556677' });
    render(<BotonConsulta {...props} modo="whatsapp" origen="bot" />);
    const campo = screen.getByLabelText('Número de WhatsApp');
    fireEvent.focus(campo);
    fireEvent.blur(campo);
    await waitFor(() => expect((screen.getByRole('radio', { name: /Usar el del bot/ }) as HTMLInputElement).disabled).toBe(false));
    expect(patches(f)).toHaveLength(0);
    expect((screen.getByRole('radio', { name: /Usar el del bot/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('número inválido: no guarda y explica', async () => {
    const f = stubFetch(null);
    render(<BotonConsulta {...props} />);
    const campo = screen.getByLabelText('Número de WhatsApp');
    fireEvent.change(campo, { target: { value: '123' } });
    fireEvent.blur(campo);
    expect(await screen.findByText('Tiene que tener entre 8 y 15 dígitos, con código de país (ej. 549351…).')).toBeTruthy();
    expect(patches(f)).toHaveLength(0);
  });

  it('si el guardado falla: vuelve al valor anterior y avisa', async () => {
    stubFetch(null, false);
    render(<BotonConsulta {...props} />);
    fireEvent.click(screen.getByRole('radio', { name: 'WhatsApp directo' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('No se pudo guardar el botón de consulta.', 'error'));
    expect(screen.getByRole('radio', { name: 'Formulario' }).getAttribute('aria-checked')).toBe('true');
  });

  it('en WhatsApp directo sin número válido avisa que sigue el formulario', async () => {
    stubFetch(null);
    render(<BotonConsulta {...props} modo="whatsapp" origen="manual" manual={null} />);
    expect(await screen.findByText('Sin número de WhatsApp, los botones siguen abriendo el formulario.')).toBeTruthy();
  });

  it('sin permiso: todo deshabilitado y lo dice', () => {
    stubFetch(null);
    render(<BotonConsulta {...props} puede={false} />);
    expect(screen.getByText('Solo un administrador o el dueño puede cambiar esto.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'WhatsApp directo' }).matches(':disabled')).toBe(true);
    expect(screen.getByLabelText('Número de WhatsApp').matches(':disabled')).toBe(true);
  });
  it('correo de avisos: al salir del campo guarda el correo normalizado', async () => {
    const f = stubFetch(null);
    render(<BotonConsulta {...props} />);
    const campo = screen.getByLabelText('Correo para avisos de consultas');
    fireEvent.change(campo, { target: { value: ' Santiago@Gmail.com ' } });
    fireEvent.blur(campo);
    await waitFor(() => expect(patches(f)).toHaveLength(1));
    expect(patches(f)[0].body).toEqual({ consultasEmail: 'santiago@gmail.com' });
    expect((campo as HTMLInputElement).value).toBe('santiago@gmail.com');
  });

  it('correo de avisos inválido: muestra el error y no guarda', async () => {
    const f = stubFetch(null);
    render(<BotonConsulta {...props} email="a@b.com" />);
    const campo = screen.getByLabelText('Correo para avisos de consultas');
    fireEvent.change(campo, { target: { value: 'santiago' } });
    fireEvent.blur(campo);
    expect(await screen.findByText(/Revisá el correo/)).toBeTruthy();
    expect(patches(f)).toHaveLength(0);
  });

  it('correo de avisos: si falla el guardado, vuelve al anterior', async () => {
    stubFetch(null, false);
    render(<BotonConsulta {...props} email="a@b.com" />);
    const campo = screen.getByLabelText('Correo para avisos de consultas') as HTMLInputElement;
    fireEvent.change(campo, { target: { value: 'c@d.com' } });
    fireEvent.blur(campo);
    await waitFor(() => expect(campo.value).toBe('a@b.com'));
    expect(toast).toHaveBeenCalled();
  });
  it('interruptor del correo: apagarlo guarda consultasEmailActivo false y lo explica', async () => {
    const f = stubFetch(null);
    render(<BotonConsulta {...props} email="a@b.com" />);
    const sw = screen.getByRole('switch', { name: 'Mandar avisos a este correo' });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    await waitFor(() => expect(patches(f)).toHaveLength(1));
    expect(patches(f)[0].body).toEqual({ consultasEmailActivo: false });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/Apagado: no se le manda nada/)).toBeTruthy();
  });

  it('interruptor del correo: si falla el guardado, vuelve como estaba', async () => {
    stubFetch(null, false);
    render(<BotonConsulta {...props} email="a@b.com" emailActivo={false} />);
    const sw = screen.getByRole('switch', { name: 'Mandar avisos a este correo' });
    fireEvent.click(sw);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(sw.getAttribute('aria-checked')).toBe('false');
  });
});

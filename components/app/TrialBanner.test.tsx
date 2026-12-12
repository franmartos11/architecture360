// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import TrialBanner from './TrialBanner';

const NOW = new Date('2026-12-12T12:00:00Z');
const inDays = (d: number) => new Date(NOW.getTime() + d * 24 * 60 * 60 * 1000).toISOString();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('TrialBanner', () => {
  it('con 12 días: cuenta los días y ofrece Quiero seguir, sin tono de aviso', () => {
    render(<TrialBanner trialEndsAt={inDays(12)} expired={false} pending={false} />);
    expect(screen.getByText('Prueba gratis · te quedan 12 días')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Quiero seguir' })).toBeTruthy();
    expect(screen.getByRole('status').getAttribute('data-tone')).toBe('info');
  });

  it('con 5 días: tono de aviso', () => {
    render(<TrialBanner trialEndsAt={inDays(5)} expired={false} pending={false} />);
    expect(screen.getByRole('status').getAttribute('data-tone')).toBe('warn');
  });

  it('con 1 día: singular', () => {
    render(<TrialBanner trialEndsAt={inDays(1)} expired={false} pending={false} />);
    expect(screen.getByText('Prueba gratis · te queda 1 día')).toBeTruthy();
  });

  it('vencida: avisa que el sitio no está en línea y sigue ofreciendo Quiero seguir', () => {
    render(<TrialBanner trialEndsAt={inDays(-2)} expired pending={false} />);
    expect(screen.getByText('Tu prueba venció. Tu sitio no está en línea, pero todo lo que cargaste sigue guardado.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Quiero seguir' })).toBeTruthy();
  });

  it('con pedido pendiente: Te escribimos en breve y sin botón', () => {
    render(<TrialBanner trialEndsAt={inDays(12)} expired={false} pending />);
    expect(screen.getByText(/Te escribimos en breve/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('Quiero seguir pide pasar a cliente y pasa a "Te escribimos en breve"', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'r1' }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<TrialBanner trialEndsAt={inDays(12)} expired={false} pending={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Quiero seguir' }));
    await waitFor(() => expect(screen.getByText(/Te escribimos en breve/)).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/empresa/cupo', expect.objectContaining({ method: 'POST', body: JSON.stringify({ tipo: 'pasar_a_cliente' }) }));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('si falla, muestra el error y deja reintentar', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'No se pudo.' }) }));
    render(<TrialBanner trialEndsAt={inDays(12)} expired={false} pending={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Quiero seguir' }));
    await waitFor(() => expect(screen.getByText('No se pudo.')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Quiero seguir' })).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { usePlatformData, type PlatformInitial } from './use-platform-data';

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ companies: [], summary: null, people: [], conflicts: [] })));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const initial: PlatformInitial = {
  empresas: { companies: [{ id: 'c1' }] as never, summary: { days: 30 } as never },
  personas: [],
  conflictos: [],
  soporte: null,
  ia: null,
};
const wants = { empresas: true, personas: true, conflictos: true, soporte: true, ia: true };

describe('usePlatformData', () => {
  it('con initial arranca lista y no pide nada al montar', () => {
    const { result } = renderHook(() => usePlatformData(wants, initial));
    expect(result.current.ready).toBe(true);
    expect(result.current.companies).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('un initial nuevo (rerender) no vuelve a pedir ni pisa el estado', () => {
    const { result, rerender } = renderHook(({ i }) => usePlatformData(wants, i), { initialProps: { i: initial } });
    rerender({ i: { ...initial, empresas: { companies: [], summary: { days: 30 } as never } } });
    expect(result.current.companies).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('con initial.error muestra el aviso, no está lista y no pide nada', () => {
    const { result } = renderHook(() => usePlatformData(wants, { error: 'No se pudo cargar el panel. Probá de nuevo en un rato.' }));
    expect(result.current.loadError).toBe('No se pudo cargar el panel. Probá de nuevo en un rato.');
    expect(result.current.ready).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reload sigue pidiendo (después de cada cambio)', async () => {
    const { result } = renderHook(() => usePlatformData({ empresas: true }, { empresas: initial.empresas }));
    result.current.reload();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/plataforma/empresas');
  });

  it('sin initial (otras pantallas) pide al montar, como antes', async () => {
    renderHook(() => usePlatformData({ empresas: true }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it('initial sin ia: pide solo el uso de IA al montar, una vez, y nada más', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ month: '2026-12', companies: [], totalUsd: 0, responses: 0 })));
    const sinIa: PlatformInitial = { ...initial };
    delete sinIa.ia;
    const { result } = renderHook(() => usePlatformData(wants, sinIa));
    await waitFor(() => expect(result.current.aiMonthly).not.toBeNull());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/plataforma/uso-ia');
  });

  it('página vieja (atrás/adelante): recarga una vez al montar', async () => {
    renderHook(() => usePlatformData({ empresas: true, personas: true, conflictos: true }, initial, Date.now() - 60_000));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls.map((c) => String(c[0])).sort()).toEqual([
      '/api/admin/plataforma/conflictos', '/api/admin/plataforma/empresas', '/api/admin/plataforma/personas',
    ]);
  });

  it('recién armada: no recarga', async () => {
    renderHook(() => usePlatformData({ empresas: true }, { empresas: initial.empresas }, Date.now() - 1_000));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('now: la hora del servidor para pintar', () => {
    const { result } = renderHook(() => usePlatformData({ empresas: true }, { empresas: initial.empresas }, Date.now() - 1_000));
    expect(Date.now() - result.current.now.getTime()).toBeGreaterThanOrEqual(1_000);
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { ARRIVALS_POLL_MS, useLeadArrivals, useTitleCount } from './use-lead-arrivals';
import { LEADS_CHANGED_EVENT } from './leads-events';

let count = 0;
const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ count }) }));
const setHidden = (hidden: boolean) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });

beforeEach(() => {
  vi.useFakeTimers();
  count = 0;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  setHidden(false);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const tick = async (ms = ARRIVALS_POLL_MS) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

describe('useLeadArrivals', () => {
  it('no pregunta al montar; a los 30 s pide el número y lo devuelve', async () => {
    const { result } = renderHook(() => useLeadArrivals('/api/x?since=1'));
    expect(fetchMock).not.toHaveBeenCalled();
    count = 2;
    await tick();
    expect(fetchMock).toHaveBeenCalledWith('/api/x?since=1');
    expect(result.current).toBe(2);
  });

  it('cuando sube el número avisa al menú (una vez por cambio)', async () => {
    const onChange = vi.fn();
    window.addEventListener(LEADS_CHANGED_EVENT, onChange);
    renderHook(() => useLeadArrivals('/api/x'));
    count = 1;
    await tick();
    await tick();
    expect(onChange).toHaveBeenCalledTimes(1);
    count = 3;
    await tick();
    expect(onChange).toHaveBeenCalledTimes(2);
    window.removeEventListener(LEADS_CHANGED_EVENT, onChange);
  });

  it('con la pestaña escondida no pregunta; al volver pregunta enseguida', async () => {
    renderHook(() => useLeadArrivals('/api/x'));
    setHidden(true);
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
    setHidden(false);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('otra URL (la lista se recargó) arranca de cero; null no pregunta', async () => {
    const { result, rerender } = renderHook(({ url }: { url: string | null }) => useLeadArrivals(url), { initialProps: { url: '/api/x?since=1' as string | null } });
    count = 4;
    await tick();
    expect(result.current).toBe(4);
    rerender({ url: '/api/x?since=2' });
    expect(result.current).toBe(0);
    rerender({ url: null });
    fetchMock.mockClear();
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('useTitleCount', () => {
  it('pone el número en el título y lo saca', () => {
    document.title = 'Consultas';
    const { rerender, unmount } = renderHook(({ n }: { n: number }) => useTitleCount(n), { initialProps: { n: 2 } });
    expect(document.title).toBe('(2) Consultas');
    rerender({ n: 5 });
    expect(document.title).toBe('(5) Consultas');
    rerender({ n: 0 });
    expect(document.title).toBe('Consultas');
    unmount();
    expect(document.title).toBe('Consultas');
  });
});

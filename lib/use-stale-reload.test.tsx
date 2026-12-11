// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { STALE_AFTER_MS, useNow, useStaleReload } from './use-stale-reload';

const NOW = new Date('2026-12-10T15:00:00Z').getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('useStaleReload', () => {
  it('página vieja (atrás/adelante con el caché del router): recarga al montar', () => {
    const reload = vi.fn();
    renderHook(() => useStaleReload(NOW - STALE_AFTER_MS - 1, reload));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('recién armada en el servidor: no recarga', () => {
    const reload = vi.fn();
    renderHook(() => useStaleReload(NOW - 2_000, reload));
    expect(reload).not.toHaveBeenCalled();
  });

  it('sin renderedAt (pantallas sin datos del servidor): no recarga', () => {
    const reload = vi.fn();
    renderHook(() => useStaleReload(undefined, reload));
    expect(reload).not.toHaveBeenCalled();
  });

  it('una sola vez: ni un rerender con otra función ni otro renderedAt vuelven a recargar', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ at, fn }) => useStaleReload(at, fn), { initialProps: { at: NOW - 60_000, fn: first } });
    rerender({ at: NOW - 120_000, fn: second });
    rerender({ at: NOW - 120_000, fn: second });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });
});

describe('useNow', () => {
  it('pinta con la hora del servidor (la hidratación coincide)', () => {
    const { result } = renderHook(() => useNow(NOW - 3_000));
    expect(result.current.getTime()).toBe(NOW - 3_000);
  });

  it('con una página vieja pasa a la hora del navegador después de montar', () => {
    const { result } = renderHook(() => useNow(NOW - 3_600_000));
    expect(result.current.getTime()).toBe(NOW);
  });

  it('sin hora del servidor usa la del navegador', () => {
    const { result } = renderHook(() => useNow(undefined));
    expect(result.current.getTime()).toBe(NOW);
  });
});

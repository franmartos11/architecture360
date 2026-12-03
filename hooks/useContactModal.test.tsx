// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook, act } from '@testing-library/react';
import { useContactModal } from './useContactModal';
import { ProjectContactoProvider } from '@/lib/project-contacto-context';
import type { ProjectContacto } from '@/lib/contacto';
import type { Unit } from '@/types';

describe('useContactModal', () => {
  it('arranca cerrado, método "email" por defecto', () => {
    const { result } = renderHook(() => useContactModal());
    expect(result.current.isOpen).toBe(false);
    expect(result.current.method).toBe('email');
  });

  it('open() sin argumento abre en "email"', () => {
    const { result } = renderHook(() => useContactModal());
    act(() => result.current.open());
    expect(result.current.isOpen).toBe(true);
    expect(result.current.method).toBe('email');
  });

  it('open("whatsapp") abre con ese método', () => {
    const { result } = renderHook(() => useContactModal());
    act(() => result.current.open('whatsapp'));
    expect(result.current.isOpen).toBe(true);
    expect(result.current.method).toBe('whatsapp');
  });

  it('close() cierra pero no resetea el método ya elegido', () => {
    const { result } = renderHook(() => useContactModal());
    act(() => result.current.open('phone'));
    act(() => result.current.close());
    expect(result.current.isOpen).toBe(false);
    expect(result.current.method).toBe('phone');
  });
});

describe('useContactModal con WhatsApp directo', () => {
  const unidad = { dbId: 'u1', name: '3B', modelName: '', floor: 3 } as unknown as Unit;
  let abrir: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    abrir = vi.fn<(url: string, target?: string) => object>(() => ({}));
    vi.stubGlobal('open', abrir);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function conContacto(contacto: ProjectContacto) {
    return function ConContacto({ children }: { children: ReactNode }) {
      return <ProjectContactoProvider contacto={contacto}>{children}</ProjectContactoProvider>;
    };
  }
  const directo = conContacto({ modo: 'whatsapp', whatsapp: '5491122334455' });
  const urlAbierta = () => decodeURIComponent(abrir.mock.calls[0][0] as string);

  it('open() abre wa.me con el mensaje del proyecto, sin abrir el modal', () => {
    const { result } = renderHook(() => useContactModal(), { wrapper: directo });
    act(() => result.current.open());
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(abrir.mock.calls[0][0]).toMatch(/^https:\/\/wa\.me\/5491122334455\?text=/);
    expect(abrir.mock.calls[0][1]).toBe('_blank');
    expect(result.current.isOpen).toBe(false);
  });

  it('con mensaje: lo manda tal cual (ej. la cuota de la calculadora)', () => {
    const { result } = renderHook(() => useContactModal(), { wrapper: directo });
    act(() => result.current.open(undefined, { message: 'Hola cuota' }));
    expect(abrir.mock.calls[0][0]).toContain('text=Hola%20cuota');
  });

  it('con unidad: el mensaje nombra la unidad', () => {
    const { result } = renderHook(() => useContactModal(), { wrapper: directo });
    act(() => result.current.open(undefined, { unit: unidad }));
    expect(urlAbierta()).toContain('3B');
  });

  it('open("whatsapp") también va directo', () => {
    const { result } = renderHook(() => useContactModal(), { wrapper: directo });
    act(() => result.current.open('whatsapp'));
    expect(abrir).toHaveBeenCalledTimes(1);
  });

  it('los botones explícitos de Email y Teléfono siguen abriendo el formulario', () => {
    const { result } = renderHook(() => useContactModal(), { wrapper: directo });
    act(() => result.current.open('email'));
    expect(result.current.isOpen).toBe(true);
    act(() => result.current.close());
    act(() => result.current.open('phone'));
    expect(result.current.isOpen).toBe(true);
    expect(abrir).not.toHaveBeenCalled();
  });

  it('en modo formulario abre el modal aunque haya número', () => {
    const { result } = renderHook(() => useContactModal(), { wrapper: conContacto({ modo: 'formulario', whatsapp: '5491122334455' }) });
    act(() => result.current.open());
    expect(result.current.isOpen).toBe(true);
    expect(abrir).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ItemTraduccion } from '@/lib/i18n/contenido/listado';

const toast = vi.fn();
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toast }));

import TraduccionesPanel from './TraduccionesPanel';
import { stubLayout } from '@/components/admin/test-layout';

stubLayout();

const item = (over: Partial<ItemTraduccion>): ItemTraduccion => ({
  clave: 'proyecto:description', seccion: 'proyecto', contexto: 'Proyecto · Descripción',
  fuente: 'Un edificio frente al parque.', texto: 'A building facing the park.', estado: 'ok', editada: false, ...over,
});

const LISTADO = {
  activo: true,
  items: [
    item({}),
    item({ clave: 'amenity:a1:name', seccion: 'amenities', contexto: 'Amenity · Pileta · Nombre', fuente: 'Pileta', texto: null, estado: 'sin-traducir' }),
    item({ clave: 'obra:entrega', seccion: 'obra', contexto: 'Entrega estimada', fuente: 'Marzo 2028', texto: 'December 2027', estado: 'cambio-original', editada: true }),
  ],
  resumen: { total: 3, pendientes: 2 },
};

function servidor(listado: unknown = LISTADO) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const { clave, texto } = JSON.parse(String(init.body));
      const actual = LISTADO.items.find(i => i.clave === clave) ?? item({ clave });
      return new Response(JSON.stringify({ ...actual, texto, editada: true, estado: 'ok' }));
    }
    if (init?.method === 'POST') return new Response(JSON.stringify({ estado: 'ok', traducidos: 2, fallidos: 0, pendientes: 0 }));
    return new Response(JSON.stringify(listado));
  });
  vi.stubGlobal('fetch', f);
  return f;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  toast.mockClear();
});

describe('TraduccionesPanel', () => {
  it('muestra castellano e inglés agrupados por sección', async () => {
    servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    expect(await screen.findByRole('heading', { name: 'Proyecto' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Amenities' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Avance de obra' })).toBeTruthy();
    expect(screen.getByText('Un edificio frente al parque.')).toBeTruthy();
    expect((screen.getByLabelText('Inglés: Proyecto · Descripción') as HTMLTextAreaElement).value).toBe('A building facing the park.');
  });

  it('marca lo sin traducir, lo que cambió y lo corregido', async () => {
    servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    const pileta = (await screen.findByText('Amenity · Pileta · Nombre')).closest('li')!;
    expect(within(pileta).getByText('Sin traducir')).toBeTruthy();
    const entrega = screen.getByText('Entrega estimada').closest('li')!;
    expect(within(entrega).getByText('Cambió el original, revisá la traducción')).toBeTruthy();
    expect(within(entrega).getByText('Corregida')).toBeTruthy();
  });

  it('"Para revisar" deja solo los pendientes', async () => {
    servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    await screen.findByText('Proyecto · Descripción');
    fireEvent.click(screen.getByRole('radio', { name: /Para revisar/ }));
    expect(screen.queryByText('Proyecto · Descripción')).toBeNull();
    expect(screen.getByText('Amenity · Pileta · Nombre')).toBeTruthy();
    expect(screen.getByText('Entrega estimada')).toBeTruthy();
  });

  it('en "Para revisar", una fila corregida no desaparece mientras se escribe', async () => {
    servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    await screen.findByText('Proyecto · Descripción');
    fireEvent.click(screen.getByRole('radio', { name: /Para revisar/ }));
    const campo = screen.getByLabelText('Inglés: Amenity · Pileta · Nombre');
    fireEvent.change(campo, { target: { value: 'Pool' } });
    fireEvent.blur(campo);
    await waitFor(() => expect(within(screen.getByText('Amenity · Pileta · Nombre').closest('li')!).getByText('Corregida')).toBeTruthy());
    expect(screen.getByLabelText('Inglés: Amenity · Pileta · Nombre')).toBe(campo);
  });

  it('corregir guarda solo después de dejar de tipear', async () => {
    const f = servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    const campo = await screen.findByLabelText('Inglés: Amenity · Pileta · Nombre');
    vi.useFakeTimers();
    fireEvent.change(campo, { target: { value: 'Po' } });
    fireEvent.change(campo, { target: { value: 'Pool' } });
    await act(async () => { vi.advanceTimersByTime(799); });
    expect(f.mock.calls.filter(c => c[1]?.method === 'PATCH')).toHaveLength(0);
    await act(async () => { vi.advanceTimersByTime(1); });
    const patches = f.mock.calls.filter(c => c[1]?.method === 'PATCH');
    expect(patches).toHaveLength(1);
    expect(patches[0][0]).toBe('/api/admin/traducciones?projectId=p1');
    expect(JSON.parse(String(patches[0][1]!.body))).toEqual({ clave: 'amenity:a1:name', texto: 'Pool' });
  });

  it('si no se pudo guardar, avisa y deja el texto', async () => {
    servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    const campo = await screen.findByLabelText('Inglés: Amenity · Pileta · Nombre');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    fireEvent.change(campo, { target: { value: 'Pool' } });
    fireEvent.blur(campo);
    await waitFor(() => expect(toast).toHaveBeenCalledWith('No se pudo guardar la traducción.', 'error'));
    expect((campo as HTMLTextAreaElement).value).toBe('Pool');
  });

  it('un editor no ve "Traducir ahora" ni "Volver a traducir"', async () => {
    servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir={false} />);
    await screen.findByText('Proyecto · Descripción');
    expect(screen.queryByRole('button', { name: 'Traducir ahora' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Volver a traducir/ })).toBeNull();
  });

  it('"Traducir ahora" avisa cuántos textos tradujo y recarga', async () => {
    const f = servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    await screen.findByText('Proyecto · Descripción');
    fireEvent.click(screen.getByRole('button', { name: 'Traducir ahora' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Listo: 2 textos traducidos.'));
    const post = f.mock.calls.find(c => c[1]?.method === 'POST')!;
    expect(post[0]).toBe('/api/admin/traducciones/traducir?projectId=p1');
    expect(JSON.parse(String(post[1]!.body))).toEqual({});
    expect(f.mock.calls.filter(c => !c[1]?.method)).toHaveLength(2);
  });

  it('"Volver a traducir" manda solo esa clave', async () => {
    const f = servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    const entrega = (await screen.findByText('Entrega estimada')).closest('li')!;
    fireEvent.click(within(entrega).getByRole('button', { name: /Volver a traducir/ }));
    await waitFor(() => expect(f.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true));
    const post = f.mock.calls.find(c => c[1]?.method === 'POST')!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({ claves: ['obra:entrega'] });
  });

  it('si la traducción falla, muestra el error de la ruta', async () => {
    servidor();
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    await screen.findByText('Proyecto · Descripción');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Ya hay una traducción en curso. Probá en un rato.' }), { status: 409 })));
    fireEvent.click(screen.getByRole('button', { name: 'Traducir ahora' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Ya hay una traducción en curso. Probá en un rato.', 'error'));
  });

  it('sin inglés activado muestra el aviso con link a Configuración', async () => {
    servidor({ activo: false, items: [], resumen: { total: 0, pendientes: 0 } });
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    expect(await screen.findByText('El sitio en inglés está apagado.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Activalo en Configuración' }).getAttribute('href')).toBe('/admin/settings');
    expect(screen.queryByRole('button', { name: 'Traducir ahora' })).toBeNull();
  });

  it('si falla la carga, ofrece reintentar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    render(<TraduccionesPanel projectId="p1" puedeTraducir />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });
});

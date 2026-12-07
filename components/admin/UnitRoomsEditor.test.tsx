// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('next/dynamic', () => ({ default: () => () => <div data-testid="pano" /> }));
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => vi.fn() }));
const confirm = vi.fn(async (_opts: { message: string }) => true);
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => confirm }));
vi.mock('@/components/ui/TransitionUtils', () => ({
  TransitionLink: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/components/admin/PolygonCanvas', () => ({
  default: ({ onShapeSelect }: { onShapeSelect?: (id: string) => void }) => (
    <button type="button" data-testid="canvas-select" onClick={() => onShapeSelect?.('cocina')}>canvas</button>
  ),
}));
// Un botón por uploader: tocarlo "termina de subir" una imagen.
vi.mock('@/components/admin/ImageUploader', () => ({
  default: ({ label, onChange }: { label?: string; onChange: (url: string) => void }) => (
    <button type="button" onClick={() => onChange('https://a.com/nueva.jpg')}>{label ?? 'uploader'}</button>
  ),
}));
vi.mock('@/components/admin/MultiImageUploader', () => ({ default: () => <div /> }));

import UnitRoomsEditor from './UnitRoomsEditor';

type Body = Record<string, unknown> & {
  rooms?: { id: string; tourNodeId?: string }[];
  levels?: { id: string; rooms: { id: string; tourNodeId?: string }[] }[];
  tourData?: { nodes: { id: string; roomId?: string; roomLevel?: string }[] };
};

const node = (id: string, name: string, extra: object = {}) => ({ id, name, imageUrl: `https://a.com/${id}.jpg`, ...extra });

const baseUnit = {
  id: 'u1',
  code: 'A1',
  floors_count: 1,
  room_plan_image: 'https://a.com/plan.png',
  rooms: [
    { id: 'living', name: 'Living', polygon: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], tourNodeId: 'n1' },
    { id: 'cocina', name: 'Cocina', polygon: [] },
  ],
  levels: [],
  tour_data: { initialNodeId: 'n1', nodes: [node('n1', 'Living'), node('z', 'z')] },
};

// hold: los PATCH quedan colgados hasta llamar release() (para ver qué
// manda un cambio hecho mientras otro todavía se está guardando).
function mockFetch(unit: object, { hold = false } = {}) {
  const patches: Body[] = [];
  const pending: (() => void)[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      patches.push(JSON.parse(String(init.body)));
      if (hold) await new Promise<void>(resolve => pending.push(resolve));
      return { ok: true, json: async () => ({}) };
    }
    if (url.startsWith('/api/admin/units/')) return { ok: true, json: async () => unit };
    return { ok: true, json: async () => [] };
  });
  vi.stubGlobal('fetch', fetchMock);
  return Object.assign(patches, { release: () => { pending.splice(0).forEach(r => r()); } });
}

const renderEditor = (props: Partial<React.ComponentProps<typeof UnitRoomsEditor>> = {}) =>
  render(<UnitRoomsEditor buildingId="b1" floorId="f1" unitId="u1" {...props} />);

describe('UnitRoomsEditor — carga del minimapa', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); confirm.mockClear(); });

  it('muestra qué falta para el minimapa', async () => {
    mockFetch(baseUnit);
    renderEditor();
    expect(await screen.findByText('Falta para el minimapa: 1 ambiente sin forma · 1 ambiente sin 360°')).toBeTruthy();
  });

  it('asignar una suelta desde la bandeja la vincula sin pisar', async () => {
    const patches = mockFetch(baseUnit);
    renderEditor();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Asignar z a ambiente' }), { target: { value: 'cocina' } });
    await waitFor(() => expect(patches).toHaveLength(1));
    const body = patches[0];
    expect(body.rooms?.find(r => r.id === 'cocina')?.tourNodeId).toBe('z');
    expect(body.rooms?.find(r => r.id === 'living')?.tourNodeId).toBe('n1');
    expect(body.tourData?.nodes.map(n => n.id)).toEqual(['n1', 'z']);
  });

  it('quitar la principal la manda a la bandeja', async () => {
    const patches = mockFetch(baseUnit);
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: /^Living/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar vista 1' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    const body = patches[0];
    expect(body.rooms?.find(r => r.id === 'living')?.tourNodeId).toBeUndefined();
    expect(body.tourData?.nodes.map(n => n.id)).toContain('n1');
    expect(await screen.findByRole('combobox', { name: 'Asignar Living a ambiente' })).toBeTruthy();
  });

  it('al abrir, las formas guardadas están en el plano y hay un ambiente elegido', async () => {
    mockFetch(baseUnit);
    renderEditor();
    expect(await screen.findByText(/· 3 puntos/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Guardar forma' })).toHaveProperty('disabled', false);
  });

  it('avisa sobre el plano qué vista falta ubicar y deja ubicarla de ahí', async () => {
    mockFetch(baseUnit);
    renderEditor();
    expect(await screen.findByText(/tiene 1 vista 360° sin ubicar/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ubicar ahora' }));
    expect(screen.getByText(/tocá el plano donde estaba la cámara/)).toBeTruthy();
    expect(screen.getByAltText('Plano de ambientes')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Volver a la forma' })).toBeTruthy();
  });

  it('sin vistas por ubicar no muestra el aviso', async () => {
    mockFetch({ ...baseUnit, tour_data: { initialNodeId: 'n1', nodes: [node('n1', 'Living', { planPoint: { x: 5, y: 5, heading: 0 } }), node('z', 'z')] } });
    renderEditor();
    await screen.findByText(/· 3 puntos/);
    expect(screen.queryByRole('button', { name: 'Ubicar ahora' })).toBeNull();
  });

  it('una subida que termina después de cambiar de ambiente no lo deja ubicando la vista del otro', async () => {
    const patches = mockFetch(baseUnit, { hold: true });
    renderEditor();
    await screen.findByText(/· 3 puntos/);
    fireEvent.click(screen.getByRole('button', { name: '+ Subir 360°' }));
    fireEvent.click(screen.getByRole('button', { name: /^Cocina/ }));
    await waitFor(() => expect(patches).toHaveLength(1));
    patches.release();
    expect(await screen.findByText(/tiene 2 vistas 360° sin ubicar/)).toBeTruthy();
    expect(screen.queryByText(/Ubicando/)).toBeNull();
  });

  it('borrar una suelta con una flecha hacia ella lo dice en singular', async () => {
    mockFetch({ ...baseUnit, tour_data: { initialNodeId: 'n1', nodes: [node('n1', 'Living', { linkHotspots: [{ targetNodeId: 'z', yaw: 0, pitch: 0 }] }), node('z', 'z')] } });
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar z' }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0].message).toBe('¿Borrar "z"? 1 escena tiene una flecha hacia esta; se va a quitar.');
  });

  it('tocar la forma de un ambiente en el plano lo elige', async () => {
    mockFetch(baseUnit);
    renderEditor();
    await screen.findByText(/· 3 puntos/);
    const select = screen.getByTestId('canvas-select');
    fireEvent.click(select, { target: { value: 'cocina' } });
    expect(screen.getByRole('textbox', { name: 'Nombre del ambiente' })).toHaveProperty('value', 'Cocina');
  });

  it('un cambio hecho mientras otro se guarda parte del primero (renombrar y guardar forma)', async () => {
    const patches = mockFetch(baseUnit, { hold: true });
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: /^Living/ }));
    const name = screen.getByRole('textbox', { name: 'Nombre del ambiente' });
    fireEvent.change(name, { target: { value: 'Sala' } });
    fireEvent.blur(name);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar forma' }));
    await waitFor(() => expect(patches.length).toBeGreaterThanOrEqual(1));
    patches.release();
    await waitFor(() => expect(patches).toHaveLength(2));
    patches.release();
    expect(patches[1].rooms?.find(r => r.id === 'living')).toMatchObject({ name: 'Sala' });
  });

  it('nombrar una vista y enseguida ubicarla no pierde el nombre', async () => {
    const patches = mockFetch(baseUnit, { hold: true });
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: /^Living/ }));
    const label = screen.getByRole('textbox', { name: 'Nombre de la vista 1' });
    fireEvent.change(label, { target: { value: 'Mesa' } });
    fireEvent.blur(label);
    fireEvent.click(screen.getByRole('button', { name: 'Ubicar vista 1' }));
    const img = screen.getByAltText('Plano de ambientes');
    img.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(img, { clientX: 40, clientY: 60 });
    await waitFor(() => expect(patches.length).toBeGreaterThanOrEqual(1));
    patches.release();
    await waitFor(() => expect(patches).toHaveLength(2));
    patches.release();
    const n1 = patches[1].tourData?.nodes.find(n => n.id === 'n1') as { viewLabel?: string; planPoint?: object } | undefined;
    expect(n1).toMatchObject({ viewLabel: 'Mesa', planPoint: { x: 40, y: 60 } });
  });

  it('avisa a la pantalla de la unidad lo que guardó (para que el resto no quede viejo)', async () => {
    mockFetch(baseUnit);
    const onUnitSaved = vi.fn();
    renderEditor({ onUnitSaved });
    fireEvent.change(await screen.findByRole('combobox', { name: 'Asignar z a ambiente' }), { target: { value: 'cocina' } });
    await waitFor(() => expect(onUnitSaved).toHaveBeenCalled());
    const saved = onUnitSaved.mock.calls[0][0] as { rooms: { id: string; tourNodeId?: string }[]; tour_data: { nodes: unknown[] } };
    expect(saved.rooms.find(r => r.id === 'cocina')?.tourNodeId).toBe('z');
    expect(saved.tour_data.nodes).toHaveLength(2);
  });

  it('en planta alta asigna con roomLevel de esa planta', async () => {
    const patches = mockFetch({
      ...baseUnit,
      floors_count: 2,
      levels: [{ id: 'pa', label: 'Planta alta', planImage: 'https://a.com/pa.png', rooms: [{ id: 'hab', name: 'Hab', polygon: [], tourNodeId: 'h1' }] }],
      tour_data: { initialNodeId: 'n1', nodes: [node('n1', 'Living'), node('h1', 'Hab'), node('z', 'z')] },
    });
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Planta alta' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Asignar z a ambiente' }), { target: { value: 'hab' } });
    await waitFor(() => expect(patches).toHaveLength(1));
    const z = patches[0].tourData?.nodes.find(n => n.id === 'z');
    expect(z).toMatchObject({ roomId: 'hab', roomLevel: 'pa' });
    expect(patches[0].levels?.[0].rooms[0].tourNodeId).toBe('h1');
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { AdminTourChapter } from '@/lib/project-tour';

const toast = vi.fn();
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toast }));

import ProjectTourSettingsSection from './ProjectTourSettingsSection';

const chapters: AdminTourChapter[] = [
  { id: 'espacios-comunes', kind: 'common', title: 'Espacios comunes', hidden: false, nodeCount: 3, thumbUrl: 'https://a.com/c.jpg' },
  { id: 'amenities-torre-a', kind: 'amenities', title: 'Amenities', hidden: true, nodeCount: 1, thumbUrl: 'https://a.com/am.jpg' },
  {
    id: 'studio', kind: 'typology', title: 'Studio', hidden: false, nodeCount: 4, thumbUrl: 'https://a.com/s.jpg',
    typology: { key: 'torre-a:studio', unitDbId: 'db-A', autoUnitDbId: 'db-A', autoCode: '1A', candidates: [{ dbId: 'db-A', code: '1A' }, { dbId: 'db-B', code: '2B' }] },
  },
];

let fetchMock: ReturnType<typeof vi.fn>;
const patches = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH').map(([, init]) => JSON.parse(init.body));

function mount(settings: unknown = { hidden: ['amenities-torre-a'] }, patchOk = true) {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return new Response('{}', { status: patchOk ? 200 : 500 });
    return new Response(JSON.stringify({ settings, chapters }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return render(<ProjectTourSettingsSection activeProjectId="p1" publicHref="/proyecto/torre/recorrido" />);
}

describe('ProjectTourSettingsSection', () => {
  beforeEach(() => toast.mockReset());
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('lists chapters with thumbnails, counts and switches', async () => {
    mount();
    expect(await screen.findByText('Espacios comunes')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Miniatura de Studio' }).getAttribute('src')).toBe('https://a.com/s.jpg');
    expect(screen.getByText('3 vistas')).toBeTruthy();
    expect(screen.getByText('1 vista')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Mostrar Espacios comunes' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Mostrar Amenities' }).getAttribute('aria-checked')).toBe('false');
    const select = screen.getByRole('combobox', { name: 'Unidad que se muestra en Studio' }) as HTMLSelectElement;
    expect(Array.from(select.options).map(o => o.textContent)).toEqual(['Automática (1A)', '1A', '2B']);
    expect(screen.getByRole('link', { name: /Ver recorrido/ }).getAttribute('href')).toBe('/proyecto/torre/recorrido');
    expect(fetchMock.mock.calls[0][0]).toContain('/api/admin/project/tour');
  });

  it('turning a chapter off PATCHes hidden with its id', async () => {
    mount();
    fireEvent.click(await screen.findByRole('switch', { name: 'Mostrar Studio' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ projectTourSettings: { hidden: ['amenities-torre-a', 'studio'] } });
    expect(screen.getByRole('switch', { name: 'Mostrar Studio' }).getAttribute('aria-checked')).toBe('false');
  });

  it('choosing a unit PATCHes representatives[key] = dbId; choosing Automática removes it (null when nothing left)', async () => {
    mount(null);
    const select = await screen.findByRole('combobox', { name: 'Unidad que se muestra en Studio' });
    fireEvent.change(select, { target: { value: 'db-B' } });
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ projectTourSettings: { representatives: { 'torre-a:studio': 'db-B' } } });
    fireEvent.change(select, { target: { value: '' } });
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1]).toEqual({ projectTourSettings: null });
  });

  it('the viewer style: Vidrio by default; Colores del sitio PATCHes look theme, and going back to Vidrio removes it', async () => {
    mount(null);
    const glass = await screen.findByRole('radio', { name: /Vidrio/ });
    const theme = screen.getByRole('radio', { name: /Colores del sitio/ });
    expect((glass as HTMLInputElement).checked).toBe(true);
    fireEvent.click(theme);
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ projectTourSettings: { look: 'theme' } });
    expect((theme as HTMLInputElement).checked).toBe(true);
    fireEvent.click(glass);
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1]).toEqual({ projectTourSettings: null });
  });

  it('a saved style comes back checked and survives other changes', async () => {
    mount({ look: 'theme' });
    expect(((await screen.findByRole('radio', { name: /Colores del sitio/ })) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Mostrar Studio' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ projectTourSettings: { hidden: ['studio'], look: 'theme' } });
  });

  it('two quick changes go out one after the other, the last one with both (never out of order)', async () => {
    const pending: ((r: Response) => void)[] = [];
    fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return new Promise<Response>(res => pending.push(res));
      return Promise.resolve(new Response(JSON.stringify({ settings: null, chapters }), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ProjectTourSettingsSection activeProjectId="p1" publicHref="/x" />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Mostrar Studio' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ projectTourSettings: { hidden: ['studio'] } });
    fireEvent.click(screen.getByRole('switch', { name: 'Mostrar Espacios comunes' }));
    // El segundo no sale mientras el primero no volvió.
    await new Promise(r => setTimeout(r, 20));
    expect(patches()).toHaveLength(1);
    pending[0](new Response('{}', { status: 200 }));
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1]).toEqual({ projectTourSettings: { hidden: ['studio', 'espacios-comunes'] } });
    pending[1](new Response('{}', { status: 200 }));
    expect(screen.getByRole('switch', { name: 'Mostrar Studio' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('switch', { name: 'Mostrar Espacios comunes' }).getAttribute('aria-checked')).toBe('false');
  });

  it('a failed save rolls back to what was last saved, even with a later change queued', async () => {
    const pending: ((r: Response) => void)[] = [];
    fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return new Promise<Response>(res => pending.push(res));
      return Promise.resolve(new Response(JSON.stringify({ settings: null, chapters }), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<ProjectTourSettingsSection activeProjectId="p1" publicHref="/x" />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Mostrar Studio' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    fireEvent.click(screen.getByRole('switch', { name: 'Mostrar Espacios comunes' }));
    pending[0](new Response('{}', { status: 500 }));
    // El que estaba en cola sale igual, con todo lo que se ve.
    await waitFor(() => expect(patches()).toHaveLength(2));
    pending[1](new Response('{}', { status: 500 }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), 'error'));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Mostrar Studio' }).getAttribute('aria-checked')).toBe('true'));
    expect(screen.getByRole('switch', { name: 'Mostrar Espacios comunes' }).getAttribute('aria-checked')).toBe('true');
  });

  it('rolls back the switch when the PATCH fails', async () => {
    mount(undefined, false);
    const sw = await screen.findByRole('switch', { name: 'Mostrar Studio' });
    fireEvent.click(sw);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), 'error'));
    expect(screen.getByRole('switch', { name: 'Mostrar Studio' }).getAttribute('aria-checked')).toBe('true');
  });

  it('with no chapters says so', async () => {
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ settings: null, chapters: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ProjectTourSettingsSection activeProjectId="p1" publicHref="/x" />);
    expect(await screen.findByText('Todavía no hay recorridos 360° cargados.')).toBeTruthy();
  });
});

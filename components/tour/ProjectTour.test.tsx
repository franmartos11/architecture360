// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { LocaleProvider } from '@/lib/i18n/client';
import type { ChapterView } from '@/lib/project-tour';
import type { TourData } from '@/types';

// Visor de mentira: como el real, uno solo para todo el recorrido; se mueve
// desde afuera con controlRef y avisa cada escena a la que llega.
const fake = vi.hoisted(() => ({ mounts: 0 }));
vi.mock('next/dynamic', () => ({
  default: () => function FakeTour(props: {
    tourData: TourData;
    focusNodeId?: string;
    onNodeChange?: (id: string) => void;
    hideNodeNav?: boolean;
    hotspotStyle?: string;
    chromeBottom?: number;
    warmNodeIds?: string[];
    miniMap?: unknown;
    controlRef?: { current: { goTo: (id: string) => void } | null };
  }) {
    const start = props.focusNodeId ?? props.tourData.initialNodeId;
    const [current, setCurrent] = useState(start);
    const move = (id: string) => { setCurrent(id); props.onNodeChange?.(id); };
    if (props.controlRef) props.controlRef.current = { goTo: move };
    // Avisa la escena con la que arranca (una vez, al montar).
    useEffect(() => {
      fake.mounts += 1;
      queueMicrotask(() => props.onNodeChange?.(start));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return (
      <div data-testid="vt" data-current={current} data-warm={props.warmNodeIds?.join(',')} data-hide={String(!!props.hideNodeNav)} data-hotspots={props.hotspotStyle ?? ''}>
        {props.tourData.nodes.map(n => (
          <button key={n.id} type="button" onClick={() => move(n.id)}>ir {n.id}</button>
        ))}
        {/* El minimapa abierto del visor: no es un menú del sitio. */}
        <button type="button" aria-expanded="true">plano</button>
      </div>
    );
  },
}));
const push = vi.fn();
vi.mock('@/components/ui/TransitionUtils', () => ({ useTransitionRouter: () => ({ push }) }));
vi.mock('@/lib/project-base-path-context', () => ({ useProjectBasePath: () => '/proyecto/torre' }));
vi.mock('@/lib/project-nav-context', () => ({ useProjectNav: () => null }));
const track = vi.fn();
vi.mock('@/components/analytics/SiteTracker', () => ({ useTrack: () => track }));
const openContact = vi.fn();
vi.mock('@/hooks/useContactModal', () => ({ useContactModal: () => ({ isOpen: false, method: 'email', open: openContact, close: vi.fn() }) }));
vi.mock('@/components/ui/LeadCaptureModal', () => ({ default: () => null }));

import ProjectTour from './ProjectTour';

const tour = (p: string, n: number): TourData => ({
  initialNodeId: `${p}-1`,
  nodes: Array.from({ length: n }, (_, i) => ({ id: `${p}-${i + 1}`, name: `${p} ${i + 1}`, imageUrl: `https://a.com/${p}-${i + 1}.jpg`, previewUrl: `https://a.com/${p}-${i + 1}-preview.jpg` })),
});

const chapters: ChapterView[] = [
  { id: 'espacios-comunes', kind: 'common', title: 'Espacios comunes', tour: tour('c', 2) },
  { id: 'amenities-torre-a', kind: 'amenities', title: 'Amenities', tour: tour('am', 1) },
  { id: 'studio', kind: 'typology', title: 'Studio', tour: tour('s', 2), typology: { modelName: 'Studio', available: 6, unitsHref: '/proyecto/torre/unidades?modelo=Studio' } },
];

function mount(over: Partial<React.ComponentProps<typeof ProjectTour>> = {}) {
  return render(
    <LocaleProvider locale="es" disponibles={['es']}>
      <ProjectTour
        projectSlug="torre"
        mode="full"
        chapters={chapters}
        initialChapterId="espacios-comunes"
        sunAzimuths={null}
        showLeads
        showStatus
        {...over}
      />
    </LocaleProvider>,
  );
}

const flush = () => act(async () => { await Promise.resolve(); });
const at = () => screen.getByTestId('vt').dataset.current;
const dock = () => screen.getByTestId('tour-dock');
const mobileDock = () => screen.getByTestId('tour-dock-mobile');
const chips = () => within(dock()).getByRole('group', { name: /^Ambientes de/ });
const current = (el: HTMLElement) => within(el).getAllByRole('button').find(b => b.getAttribute('aria-current') === 'true')?.textContent?.trim();
const chapterButton = (label: string) => screen.getAllByRole('button', { name: label })[0];

describe('ProjectTour', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/proyecto/torre/recorrido');
    push.mockClear();
    openContact.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('the dock shows the progress by chapter and the views of the current one', async () => {
    mount();
    await flush();
    const segments = within(dock()).getByRole('group', { name: 'Capítulos' });
    expect(within(segments).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual([
      'Ir al capítulo 1: Espacios comunes',
      'Ir al capítulo 2: Amenities',
      'Ir al capítulo 3: Studio',
    ]);
    expect(within(segments).getAllByRole('button')[0].getAttribute('aria-current')).toBe('true');
    expect(within(chips()).getAllByRole('button').map(b => b.textContent)).toEqual(['c 1', 'c 2']);
    expect(current(chips())).toBe('c 1');
    expect(track).toHaveBeenCalledWith('tour');
    // El recorrido maneja su propia navegación: el visor va sin la suya y con las flechas en píldora.
    expect(screen.getByTestId('vt').dataset.hide).toBe('true');
    expect(screen.getByTestId('vt').dataset.hotspots).toBe('pill');
  });

  it('one viewer for the whole tour: changing chapter does not rebuild it, only the current chapter and its neighbors are warm', async () => {
    fake.mounts = 0;
    mount();
    await flush();
    expect(screen.getByTestId('vt').dataset.warm).toBe('espacios-comunes::c-1,espacios-comunes::c-2,amenities-torre-a::am-1');
    fireEvent.click(within(dock()).getByRole('button', { name: 'Ir al capítulo 3: Studio' }));
    await flush();
    expect(at()).toBe('studio::s-1');
    expect(window.location.search).toContain('capitulo=studio');
    expect(screen.getByTestId('vt').dataset.warm).toBe('amenities-torre-a::am-1,studio::s-1,studio::s-2');
    expect(fake.mounts).toBe(1);
  });

  it('the arrows on the photo move the visitor too: the chapter follows the viewer', async () => {
    mount({ initialNodeId: 'c-2' });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'ir amenities-torre-a::am-1' }));
    await flush();
    expect(within(dock()).getByRole('group', { name: 'Ambientes de Amenities' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('am 1');
  });

  it('heading says where you are: view name and its position in the chapter', async () => {
    mount();
    await flush();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('c 1');
    expect(screen.getByText('Ambiente 1 de 2 · arrastrá para mirar alrededor')).toBeTruthy();
    expect(chapterButton('Capítulo 1 de 3 · Espacios comunes')).toBeTruthy();
  });

  it('Siguiente always exists: next view inside the chapter, without leaving it', async () => {
    mount();
    await flush();
    fireEvent.click(within(dock()).getByRole('button', { name: 'Siguiente: c 2' }));
    await flush();
    expect(current(chips())).toBe('c 2');
    expect(at()).toBe('espacios-comunes::c-2');
    expect(window.location.search).toContain('escena=c-2');
  });

  it('at the last view of a chapter it becomes Siguiente capítulo and announces the chapter', async () => {
    vi.useFakeTimers();
    mount();
    await flush();
    fireEvent.click(within(chips()).getByRole('button', { name: 'c 2' }));
    await flush();
    fireEvent.click(within(dock()).getByRole('button', { name: /Siguiente capítulo: Amenities/ }));
    await flush();
    expect(at()).toBe('amenities-torre-a::am-1');
    expect(window.location.search).toContain('capitulo=amenities-torre-a');
    expect(screen.getByRole('status').textContent).toBe('Capítulo 2 de 3Amenities1 ambiente');
    await act(async () => { vi.advanceTimersByTime(2300); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('Anterior from the first view of a chapter goes to the last view of the previous one, and is off at the very start', async () => {
    mount();
    await flush();
    expect((within(dock()).getByRole('button', { name: /^Anterior/ }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    mount({ initialChapterId: 'amenities-torre-a' });
    await flush();
    fireEvent.click(within(dock()).getByRole('button', { name: 'Anterior: c 2' }));
    await flush();
    expect(at()).toBe('espacios-comunes::c-2');
    expect(window.location.search).toContain('escena=c-2');
  });

  it('at the very end: Terminaste el recorrido · Consultar, or just the text without leads', async () => {
    mount({ initialChapterId: 'studio', initialNodeId: 's-2' });
    await flush();
    fireEvent.click(within(dock()).getByRole('button', { name: 'Terminaste el recorrido · Consultar' }));
    expect(openContact).toHaveBeenCalled();
    cleanup();
    mount({ initialChapterId: 'studio', initialNodeId: 's-2', showLeads: false });
    await flush();
    expect(within(dock()).queryByRole('button', { name: /Consultar/ })).toBeNull();
    expect(within(dock()).getByText('Terminaste el recorrido')).toBeTruthy();
  });

  it('mobile end of a typology: the card already offers Consultar, so the dock just closes the tour', async () => {
    mount({ initialChapterId: 'studio', initialNodeId: 's-2' });
    await flush();
    expect(within(mobileDock()).queryByRole('button', { name: /Consultar/ })).toBeNull();
    expect(within(mobileDock()).getByText('Terminaste el recorrido')).toBeTruthy();
  });

  it('the chapter menu lists every chapter with its views and goes to the one picked', async () => {
    mount();
    await flush();
    const button = chapterButton('Capítulo 1 de 3 · Espacios comunes');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('dialog', { name: 'Capítulos' });
    expect(within(menu).getByText('Studio')).toBeTruthy();
    fireEvent.click(within(menu).getByRole('button', { name: 's 2' }));
    await flush();
    expect(at()).toBe('studio::s-2');
    expect(screen.queryByRole('dialog', { name: 'Capítulos' })).toBeNull();
  });

  it('the chapter menu closes with Escape (staying in the tour) and with a click outside', async () => {
    mount();
    await flush();
    const button = chapterButton('Capítulo 1 de 3 · Espacios comunes');
    fireEvent.click(button);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(button);
    fireEvent.pointerDown(document.body);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('mobile: the dock says the view and Ver todos opens the whole tour in a sheet', async () => {
    mount();
    await flush();
    const all = within(mobileDock()).getByRole('button', { name: 'Ver todos los ambientes' });
    expect(all.textContent).toContain('c 1');
    expect(all.textContent).toContain('1 de 2');
    fireEvent.click(all);
    const sheet = screen.getByRole('dialog', { name: 'Recorrido' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'am 1' }));
    await flush();
    expect(at()).toBe('amenities-torre-a::am-1');
    expect(screen.queryByRole('dialog', { name: 'Recorrido' })).toBeNull();
  });

  it('mobile: at the end of a chapter the arrow gives way to the Siguiente capítulo button', async () => {
    mount({ initialNodeId: 'c-2' });
    await flush();
    expect(within(mobileDock()).queryByRole('button', { name: /^Siguiente: / })).toBeNull();
    fireEvent.click(within(mobileDock()).getByRole('button', { name: /Siguiente capítulo: Amenities/ }));
    await flush();
    expect(at()).toBe('amenities-torre-a::am-1');
  });

  it('typology card: units link always, available count only with showStatus, Consultar only with showLeads', async () => {
    mount({ initialChapterId: 'studio' });
    await flush();
    const card = screen.getAllByTestId('tour-unit')[0];
    expect(within(card).getByText('Estás recorriendo')).toBeTruthy();
    expect(within(card).getByText('6 disponibles')).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'Ver unidades' }).getAttribute('href')).toBe('/proyecto/torre/unidades?modelo=Studio');
    fireEvent.click(within(card).getByRole('button', { name: 'Consultar' }));
    expect(openContact).toHaveBeenCalled();
    cleanup();
    mount({ initialChapterId: 'studio', showStatus: false, showLeads: false });
    await flush();
    const plain = screen.getAllByTestId('tour-unit')[0];
    expect(within(plain).queryByText(/disponible/)).toBeNull();
    expect(within(plain).queryByRole('button', { name: 'Consultar' })).toBeNull();
    expect(within(plain).getByRole('link', { name: 'Ver unidades' })).toBeTruthy();
  });

  it('typology card uses singular for one available unit', async () => {
    const one = chapters.map(c => (c.typology ? { ...c, typology: { ...c.typology, available: 1 } } : c));
    mount({ chapters: one, initialChapterId: 'studio' });
    await flush();
    expect(within(screen.getAllByTestId('tour-unit')[0]).getByText('1 disponible')).toBeTruthy();
  });

  it('single mode: no chapter progress and no jump to other chapters', async () => {
    mount({ mode: 'single', chapters: [chapters[0]], initialChapterId: 'espacios-comunes', initialNodeId: 'c-2' });
    await flush();
    expect(within(dock()).queryByRole('group', { name: 'Capítulos' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Siguiente capítulo/ })).toBeNull();
    expect(within(dock()).getByText('Terminaste el recorrido · Consultar')).toBeTruthy();
  });

  it('embed keeps the plain viewer with its own navigation', async () => {
    window.history.replaceState(null, '', '/proyecto/torre/recorrido?embed=true');
    mount({ mode: 'single', chapters: [chapters[0]], embed: true });
    await flush();
    expect(screen.queryByTestId('tour-dock')).toBeNull();
    expect(screen.getByTestId('vt').dataset.hide).toBe('false');
  });

  it('node change writes escena to the URL and keeps embed', async () => {
    window.history.replaceState(null, '', '/proyecto/torre/recorrido?embed=true&focus=c-1');
    mount({ mode: 'single', chapters: [chapters[0]], embed: true });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'ir espacios-comunes::c-2' }));
    const params = new URLSearchParams(window.location.search);
    expect(params.get('capitulo')).toBe('espacios-comunes');
    expect(params.get('escena')).toBe('c-2');
    expect(params.get('embed')).toBe('true');
    expect(params.get('focus')).toBeNull();
  });

  it('starts at initialNodeId', async () => {
    mount({ initialChapterId: 'studio', initialNodeId: 's-2' });
    await flush();
    expect(at()).toBe('studio::s-2');
  });

  it('Escape goes back, also with the viewer minimap open, but not with a site menu open', async () => {
    mount();
    await flush();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(push).toHaveBeenCalledTimes(1);
    push.mockClear();
    const menu = document.createElement('button');
    menu.setAttribute('aria-expanded', 'true');
    document.body.appendChild(menu);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(push).not.toHaveBeenCalled();
    menu.remove();
  });

  it('fullscreen: the button toggles it and Escape leaves it before leaving the tour', async () => {
    mount();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Pantalla completa' }));
    const exit = screen.getByRole('button', { name: 'Salir de pantalla completa' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(push).not.toHaveBeenCalled();
    expect(exit.getAttribute('aria-label')).toBe('Pantalla completa');
  });

  it('preloads previews of all chapters after 1500 ms', async () => {
    vi.useFakeTimers();
    const srcs: string[] = [];
    const RealImage = window.Image;
    vi.stubGlobal('Image', class { set src(v: string) { srcs.push(v); } decoding = ''; });
    mount();
    await act(async () => { vi.advanceTimersByTime(1400); });
    expect(srcs.filter(s => s.includes('preview'))).toHaveLength(0);
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(srcs.filter(s => s.includes('preview')).sort()).toEqual([
      'https://a.com/am-1-preview.jpg',
      'https://a.com/c-1-preview.jpg',
      'https://a.com/c-2-preview.jpg',
      'https://a.com/s-1-preview.jpg',
      'https://a.com/s-2-preview.jpg',
    ]);
    vi.stubGlobal('Image', RealImage);
    vi.unstubAllGlobals();
  });
});

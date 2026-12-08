// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { LocaleProvider } from '@/lib/i18n/client';
import type { ChapterView } from '@/lib/project-tour';
import type { TourData } from '@/types';
import { formatPrice } from '@/lib/units';

// Visor de mentira: como el real, uno solo para todo el recorrido; se mueve
// desde afuera con controlRef y avisa cada escena a la que llega.
const fake = vi.hoisted(() => ({ mounts: 0, hasChat: false, inSite: false }));
vi.mock('next/dynamic', () => ({
  default: () => function FakeTour(props: {
    tourData: TourData;
    focusNodeId?: string;
    onNodeChange?: (id: string) => void;
    hideNodeNav?: boolean;
    hotspotStyle?: string;
    warmNodeIds?: string[];
    miniMapVariant?: string;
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
      <div
        data-testid="vt"
        data-current={current}
        data-warm={props.warmNodeIds?.join(',')}
        data-hide={String(!!props.hideNodeNav)}
        data-hotspots={props.hotspotStyle ?? ''}
        data-minimap={props.miniMapVariant ?? ''}
      >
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
// Dentro del sitio el encabezado tiene "Contactar" (showLeads).
vi.mock('@/lib/project-nav-context', () => ({
  useProjectNav: () => (fake.hasChat || fake.inSite ? { hasChat: fake.hasChat, showLeads: fake.inSite, explore: { hasFacade: false } } : null),
}));
const track = vi.fn();
vi.mock('@/components/analytics/SiteTracker', () => ({ useTrack: () => track }));
const openContact = vi.fn();
vi.mock('@/hooks/useContactModal', () => ({ useContactModal: () => ({ isOpen: false, method: 'email', open: openContact, close: vi.fn() }) }));
vi.mock('@/components/ui/LeadCaptureModal', () => ({ default: () => null }));
const openChat = vi.fn();
vi.mock('@/lib/chat/abrir-chat', () => ({ abrirChat: () => openChat(), useBotonChatEnPagina: () => {} }));

import ProjectTour from './ProjectTour';

const tour = (nodes: [string, string][]): TourData => ({
  initialNodeId: nodes[0][0],
  nodes: nodes.map(([id, name]) => ({ id, name, imageUrl: `https://a.com/${id}.jpg`, previewUrl: `https://a.com/${id}-preview.jpg` })),
});

const chapters: ChapterView[] = [
  { id: 'espacios-comunes', kind: 'common', title: 'Espacios comunes', tour: tour([['c-1', 'Acceso'], ['c-2', 'Exterior']]) },
  { id: 'amenities-torre-a', kind: 'amenities', title: 'Amenities', tour: tour([['am-1', 'Pileta']]) },
  {
    id: 'studio',
    kind: 'typology',
    title: 'Studio · Torre A',
    tour: tour([['s-1', 'Living'], ['s-2', 'living'], ['s-3', 'Cocina']]),
    typology: { modelName: 'Studio', available: 6, unitsHref: '/proyecto/torre/unidades?modelo=Studio', tower: 'Torre A', fromPrice: { amount: 120000, currency: 'USD' } },
  },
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
const bar = () => screen.getByRole('navigation', { name: 'Recorrido' });
const center = () => within(bar()).getByRole('button', { name: /Ver todo el recorrido$/ });
const sheet = () => screen.getAllByRole('dialog', { name: 'Todo el recorrido' })[0];
const availability = () => screen.getAllByTestId('tour-availability')[0];

describe('ProjectTour', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/proyecto/torre/recorrido');
    push.mockClear();
    openContact.mockClear();
    openChat.mockClear();
    fake.hasChat = false;
    fake.inSite = false;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('the bar says the room and, small, the chapter; the viewer goes without its own navigation and with glass', async () => {
    mount();
    await flush();
    expect(center().getAttribute('aria-label')).toBe('Acceso. Ver todo el recorrido');
    expect(within(bar()).getByText('Espacios comunes')).toBeTruthy();
    expect(track).toHaveBeenCalledWith('tour');
    const vt = screen.getByTestId('vt');
    expect(vt.dataset.hide).toBe('true');
    expect(vt.dataset.hotspots).toBe('pill');
    expect(vt.dataset.minimap).toBe('glass');
  });

  it('the tour goes at the scale of its design (16 px), not the site one, from the bar to the minimap in the viewer', async () => {
    mount();
    await flush();
    expect(bar().closest('.tour-ui')).toBeTruthy();
    expect(screen.getByTestId('vt').closest('.tour-ui')).toBeTruthy();
  });

  it('the viewer style: liquid glass by default, or the site colors when the project chose them', async () => {
    mount();
    await flush();
    expect(bar().closest('[data-tour-look]')?.getAttribute('data-tour-look')).toBe('glass');
    cleanup();
    mount({ look: 'theme' });
    await flush();
    expect(bar().closest('[data-tour-look]')?.getAttribute('data-tour-look')).toBe('theme');
    // El visor (plano, flechas de la foto) va adentro: toma el mismo estilo.
    expect(screen.getByTestId('vt').closest('[data-tour-look]')?.getAttribute('data-tour-look')).toBe('theme');
  });

  it('a line on the edge of the bar shows how much of the whole tour was seen', async () => {
    mount({ initialChapterId: 'amenities-torre-a' });
    await flush();
    // Vista 3 de 6.
    expect(within(bar()).getByTestId('tour-progress').style.width).toBe('50%');
  });

  it('one viewer for the whole tour: changing chapter does not rebuild it, only the current chapter and its neighbors are warm', async () => {
    fake.mounts = 0;
    mount();
    await flush();
    expect(screen.getByTestId('vt').dataset.warm).toBe('espacios-comunes::c-1,espacios-comunes::c-2,amenities-torre-a::am-1');
    fireEvent.click(center());
    fireEvent.click(within(sheet()).getByRole('button', { name: /^Torre A/ }));
    fireEvent.click(within(sheet()).getByRole('button', { name: /^Cocina/ }));
    await flush();
    expect(at()).toBe('studio::s-3');
    expect(window.location.search).toContain('capitulo=studio');
    expect(screen.getByTestId('vt').dataset.warm).toBe('amenities-torre-a::am-1,studio::s-1,studio::s-2,studio::s-3');
    expect(fake.mounts).toBe(1);
  });

  it('the arrows on the photo move the visitor too: the chapter follows the viewer', async () => {
    mount({ initialNodeId: 'c-2' });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'ir amenities-torre-a::am-1' }));
    await flush();
    expect(center().getAttribute('aria-label')).toBe('Pileta. Ver todo el recorrido');
    expect(within(bar()).getByText('Amenities')).toBeTruthy();
  });

  it('› goes to the next room, without leaving the chapter', async () => {
    mount();
    await flush();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Siguiente: Exterior' }));
    await flush();
    expect(at()).toBe('espacios-comunes::c-2');
    expect(window.location.search).toContain('escena=c-2');
  });

  it('views of the same room are one room: Vista 1 de 2 and Siguiente vista; a typology shows the tower with the model apart', async () => {
    mount({ initialChapterId: 'studio' });
    await flush();
    expect(center().getAttribute('aria-label')).toBe('Living. Ver todo el recorrido');
    expect(within(bar()).getByText('Torre A · Vista 1 de 2')).toBeTruthy();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Siguiente vista' }));
    await flush();
    expect(at()).toBe('studio::s-2');
    expect(within(bar()).getByText('Torre A · Vista 2 de 2')).toBeTruthy();
  });

  it('a chapter whose views only have file names goes by the chapter name, with Vista 1, Vista 2 in the list', async () => {
    vi.useFakeTimers();
    const files: ChapterView[] = [
      { id: 'comunes', kind: 'common', title: 'Espacios comunes', tour: tour([['p2', 'Panorama2'], ['p1', 'Panorama1']]) },
      chapters[2],
    ];
    mount({ chapters: files, initialChapterId: 'comunes' });
    await flush();
    expect(center().getAttribute('aria-label')).toBe('Espacios comunes. Ver todo el recorrido');
    expect(within(bar()).getByText('Vista 1 de 2')).toBeTruthy();
    expect(within(bar()).queryByText(/Panorama/)).toBeNull();
    fireEvent.click(center());
    const list = sheet();
    expect(within(list).getByText('2 vistas')).toBeTruthy();
    expect(within(list).getByRole('button', { name: /^Vista 1/ }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(within(list).getByRole('button', { name: /^Vista 2/ }));
    await flush();
    expect(at()).toBe('comunes::p1');
    expect(within(bar()).getByText('Vista 2 de 2')).toBeTruthy();
    // Volviendo desde la tipología: el aviso tampoco cuenta "1 ambiente".
    fireEvent.click(within(bar()).getByRole('button', { name: 'Siguiente capítulo: Torre A' }));
    await flush();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Anterior: Vista 2' }));
    await flush();
    expect(screen.getByRole('status').textContent).toBe('Capítulo 1 de 2Espacios comunes2 vistas');
  });

  it('the views with a file name among real rooms are Otras vistas, each one Vista n', async () => {
    const mixed: ChapterView[] = [
      { id: 'casa', kind: 'common', title: 'Casa', tour: tour([['l', 'Living'], ['f1', 'Panorama14'], ['f2', 'Panorama3']]) },
    ];
    mount({ chapters: mixed, initialChapterId: 'casa', initialNodeId: 'f2' });
    await flush();
    expect(center().getAttribute('aria-label')).toBe('Otras vistas. Ver todo el recorrido');
    expect(within(bar()).getByText('Casa · Vista 2 de 2')).toBeTruthy();
    expect(within(bar()).getByRole('button', { name: 'Anterior: Vista 1' })).toBeTruthy();
  });

  it('at the last view of a chapter › takes the accent, says the chapter and announces it on arrival', async () => {
    vi.useFakeTimers();
    mount({ initialNodeId: 'c-2' });
    await flush();
    const next = within(bar()).getByRole('button', { name: 'Siguiente capítulo: Amenities' });
    expect(next.dataset.kind).toBe('chapter');
    fireEvent.click(next);
    await flush();
    expect(at()).toBe('amenities-torre-a::am-1');
    expect(window.location.search).toContain('capitulo=amenities-torre-a');
    expect(screen.getByRole('status').textContent).toBe('Capítulo 2 de 3Amenities1 ambiente · 1 vista');
    await act(async () => { vi.advanceTimersByTime(2700); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('‹ from the first view of a chapter goes to the last of the previous one, and is off at the very start', async () => {
    mount();
    await flush();
    expect((within(bar()).getByRole('button', { name: 'Anterior' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    mount({ initialChapterId: 'amenities-torre-a' });
    await flush();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Anterior: Exterior' }));
    await flush();
    expect(at()).toBe('espacios-comunes::c-2');
  });

  it('at the very end › becomes Consultar por the chapter, or just the end without leads', async () => {
    mount({ initialChapterId: 'studio', initialNodeId: 's-3' });
    await flush();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Consultar por Torre A' }));
    expect(openContact).toHaveBeenCalled();
    cleanup();
    mount({ initialChapterId: 'studio', initialNodeId: 's-3', showLeads: false });
    await flush();
    expect(within(bar()).queryByRole('button', { name: /Consultar/ })).toBeNull();
    expect((within(bar()).getByRole('button', { name: 'Terminaste el recorrido' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('touching the name opens the whole tour: one chapter open at a time, with its rooms, floor-free meta and ✓ on the seen ones', async () => {
    mount({ initialChapterId: 'amenities-torre-a' });
    await flush();
    fireEvent.click(center());
    expect(center().getAttribute('aria-expanded')).toBe('true');
    const list = sheet();
    const heads = within(list).getAllByRole('button', { expanded: false }).concat(within(list).getAllByRole('button', { expanded: true }));
    expect(heads).toHaveLength(3);
    // El capítulo actual arranca abierto.
    const amen = within(list).getByRole('button', { name: /^Amenities/ });
    expect(amen.getAttribute('aria-expanded')).toBe('true');
    expect(within(list).getByRole('button', { name: /^Pileta/ }).getAttribute('aria-current')).toBe('true');
    // Otro capítulo: se abre y cierra el anterior.
    fireEvent.click(within(list).getByRole('button', { name: /^Espacios comunes/ }));
    expect(amen.getAttribute('aria-expanded')).toBe('false');
    expect(within(list).getByRole('button', { name: /^Acceso/ }).dataset.state).toBe('done');
    // La tipología: torre como nombre y el modelo como etiqueta.
    expect(within(list).getByText('Studio · 2 ambientes · 3 vistas')).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: /^Torre A/ }));
    expect(within(sheet()).getByRole('button', { name: /^Living/ }).textContent).toContain('2 vistas');
    fireEvent.click(within(sheet()).getByRole('button', { name: /^Living/ }));
    await flush();
    expect(at()).toBe('studio::s-1');
    expect(screen.queryByRole('dialog', { name: 'Todo el recorrido' })).toBeNull();
  });

  it('the whole tour closes with Escape (staying in the tour), with a click outside and with Cerrar on the phone', async () => {
    mount();
    await flush();
    fireEvent.click(center());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(center().getAttribute('aria-expanded')).toBe('false');
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(center());
    fireEvent.pointerDown(document.body);
    expect(center().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(center());
    fireEvent.click(screen.getAllByRole('button', { name: 'Cerrar' })[0]);
    expect(screen.queryByRole('dialog', { name: 'Todo el recorrido' })).toBeNull();
  });

  it('availability: only in a typology, says what it counts and from what price, Ver unidades always, Consultar with showLeads', async () => {
    mount();
    await flush();
    expect(screen.queryByTestId('tour-availability')).toBeNull();
    cleanup();
    mount({ initialChapterId: 'studio' });
    await flush();
    // El nombre es el mismo que la barra (con varias torres, la torre).
    expect(within(availability()).getByText('Torre A')).toBeTruthy();
    expect(within(availability()).getByText('6 disponibles')).toBeTruthy();
    expect(within(availability()).getByText(`Desde ${formatPrice(120000, 'USD', 'es')}`)).toBeTruthy();
    expect(within(availability()).getByRole('link', { name: 'Ver unidades' }).getAttribute('href')).toBe('/proyecto/torre/unidades?modelo=Studio');
    fireEvent.click(within(availability()).getByRole('button', { name: 'Consultar' }));
    expect(openContact).toHaveBeenCalled();
    cleanup();
    mount({ initialChapterId: 'studio', showStatus: false, showLeads: false });
    await flush();
    expect(within(availability()).queryByText(/disponible/)).toBeNull();
    expect(within(availability()).queryByRole('button', { name: 'Consultar' })).toBeNull();
    expect(within(availability()).getByRole('link', { name: 'Ver unidades' })).toBeTruthy();
  });

  it('in the site, Consultar is the Contactar of the header: it is not repeated in the pill, only in fullscreen where the header is not seen', async () => {
    fake.inSite = true;
    mount({ initialChapterId: 'studio' });
    await flush();
    expect(within(availability()).queryByRole('button', { name: 'Consultar' })).toBeNull();
    expect(within(availability()).getByRole('link', { name: 'Ver unidades' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pantalla completa' }));
    fireEvent.click(within(availability()).getByRole('button', { name: 'Consultar' }));
    expect(openContact).toHaveBeenCalled();
  });

  it('availability uses singular for one unit', async () => {
    const one = chapters.map(c => (c.typology ? { ...c, typology: { ...c.typology, available: 1 } } : c));
    mount({ chapters: one, initialChapterId: 'studio' });
    await flush();
    expect(within(availability()).getByText('1 disponible')).toBeTruthy();
  });

  it('the AI assistant sits with the tour when the project has chat', async () => {
    mount();
    await flush();
    expect(screen.queryByRole('button', { name: 'Asistente IA' })).toBeNull();
    cleanup();
    fake.hasChat = true;
    mount();
    await flush();
    fireEvent.click(screen.getAllByRole('button', { name: 'Asistente IA' })[0]);
    expect(openChat).toHaveBeenCalled();
  });

  it('single mode: only its chapter, never the next one', async () => {
    mount({ mode: 'single', chapters: [chapters[0]], initialChapterId: 'espacios-comunes', initialNodeId: 'c-2' });
    await flush();
    expect(within(bar()).queryByRole('button', { name: /Siguiente capítulo/ })).toBeNull();
    expect(within(bar()).getByRole('button', { name: 'Consultar por Espacios comunes' })).toBeTruthy();
    fireEvent.click(center());
    expect(within(sheet()).queryByRole('button', { name: /^Amenities/ })).toBeNull();
  });

  it('embed keeps the plain viewer with its own navigation', async () => {
    window.history.replaceState(null, '', '/proyecto/torre/recorrido?embed=true');
    mount({ mode: 'single', chapters: [chapters[0]], embed: true });
    await flush();
    expect(screen.queryByRole('navigation', { name: 'Recorrido' })).toBeNull();
    expect(screen.getByTestId('vt').dataset.hide).toBe('false');
    expect(screen.getByTestId('vt').dataset.minimap).toBe('');
    expect(screen.getByTestId('vt').closest('.tour-ui')).toBeNull();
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

  it('← and → go back and forth (to present from a laptop), but not while typing nor with the list open', async () => {
    mount();
    await flush();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await flush();
    expect(at()).toBe('espacios-comunes::c-2');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await flush();
    expect(at()).toBe('amenities-torre-a::am-1');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    await flush();
    expect(at()).toBe('espacios-comunes::c-2');
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'ArrowLeft' });
    await flush();
    expect(at()).toBe('espacios-comunes::c-2');
    input.remove();
    fireEvent.click(center());
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    await flush();
    expect(at()).toBe('espacios-comunes::c-2');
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

  describe('with the browser fullscreen', () => {
    let request: ReturnType<typeof vi.fn>;
    let exit: ReturnType<typeof vi.fn>;
    const setFullscreenElement = (el: Element | null) => {
      Object.defineProperty(document, 'fullscreenElement', { value: el, configurable: true });
      document.dispatchEvent(new Event('fullscreenchange'));
    };
    beforeEach(() => {
      Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
      request = vi.fn(function (this: Element) { setFullscreenElement(this); return Promise.resolve(); });
      exit = vi.fn(() => { setFullscreenElement(null); return Promise.resolve(); });
      Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { value: request, configurable: true });
      Object.defineProperty(document, 'exitFullscreen', { value: exit, configurable: true });
    });
    afterEach(() => {
      Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });
      // Sin la API, como jsdom (y el iPhone).
      delete (document as { fullscreenEnabled?: boolean }).fullscreenEnabled;
      delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen;
      delete (document as { exitFullscreen?: unknown }).exitFullscreen;
    });

    it('the button puts the whole tour in the browser fullscreen and takes it out', async () => {
      mount();
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'Pantalla completa' }));
      expect(request).toHaveBeenCalledTimes(1);
      expect((request.mock.contexts[0] as Element).contains(bar())).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Salir de pantalla completa' }));
      expect(exit).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Pantalla completa' })).toBeTruthy();
    });

    it('the Escape that left the fullscreen does not leave the tour', async () => {
      mount();
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'Pantalla completa' }));
      // El navegador sale solo con Escape y recién después avisa la tecla.
      act(() => setFullscreenElement(null));
      expect(screen.getByRole('button', { name: 'Pantalla completa' })).toBeTruthy();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(push).not.toHaveBeenCalled();
    });

    it('the inquiry and the chat open in the page: they leave the fullscreen first, or they would not be seen', async () => {
      fake.hasChat = true;
      mount({ initialChapterId: 'studio' });
      await flush();
      fireEvent.click(screen.getByRole('button', { name: 'Pantalla completa' }));
      fireEvent.click(within(availability()).getByRole('button', { name: 'Consultar' }));
      expect(exit).toHaveBeenCalledTimes(1);
      expect(openContact).toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Pantalla completa' }));
      fireEvent.click(screen.getAllByRole('button', { name: 'Asistente IA' })[0]);
      expect(exit).toHaveBeenCalledTimes(2);
      expect(openChat).toHaveBeenCalled();
    });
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
      'https://a.com/s-3-preview.jpg',
    ]);
    vi.stubGlobal('Image', RealImage);
    vi.unstubAllGlobals();
  });
});

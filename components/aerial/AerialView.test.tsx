// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import MotionProvider from '@/components/ui/MotionProvider';
import type { Project } from '@/types';
import AerialView from './AerialView';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/proyecto/torre/masterplan',
}));
vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => true };
});

beforeAll(() => {
  class IO { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
  (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = IO;
  class RO { observe() {} unobserve() {} disconnect() {} }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
});
afterEach(() => cleanup());

function proyecto(over: Partial<Project> = {}): Project {
  return {
    id: 'p1', slug: 'torre', name: 'Torre', description: '', location: 'Palermo',
    masterplanImage: 'https://x/mp.jpg', projectType: 'edificio', saleMode: 'venta',
    aerialSlides: [], buildings: [], units: [], amenities: [], pointsOfInterest: [],
    ...over,
  } as unknown as Project;
}

describe('AerialView: brief', () => {
  it('no muestra botón de brief aunque haya uno (va en la barra del sitio)', () => {
    render(<MotionProvider><AerialView project={proyecto({ briefPdfUrl: 'https://x/brief/1-a/brief.pdf' })} /></MotionProvider>);
    expect(screen.queryByRole('link', { name: /brief/i })).toBeNull();
  });
});

describe('AerialView: foto para celular', () => {
  const slide = {
    id: 's1', label: 'Frente', imageUrl: '/pc.jpg', mobileImageUrl: '/celu.jpg',
    hotspots: [{ buildingId: 'b1', x: 50, y: 50 }],
    mobileHotspots: [{ buildingId: 'b2', x: 50, y: 50 }],
  };
  const buildings = [{ id: 'b1', name: 'Torre Uno', totalFloors: 5 }, { id: 'b2', name: 'Torre Dos', totalFloors: 5 }];
  const conPantalla = (celular: boolean) => {
    window.matchMedia = ((q: string) => ({
      matches: celular && q.includes('max-width'), media: q,
      addEventListener() {}, removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
  };

  it('<picture>: la de siempre desde 640px y la vertical por defecto', () => {
    conPantalla(false);
    const { container } = render(<MotionProvider><AerialView project={proyecto({ aerialSlides: [slide], buildings } as never)} /></MotionProvider>);
    expect(container.querySelector('picture source')?.getAttribute('media')).toBe('(min-width: 640px)');
    expect(container.querySelector('picture source')?.getAttribute('srcset')).toContain('pc.jpg');
    expect(container.querySelector('picture img')?.getAttribute('srcset')).toContain('celu.jpg');
  });

  it('en la computadora usa las marcas de la de siempre', () => {
    conPantalla(false);
    render(<MotionProvider><AerialView project={proyecto({ aerialSlides: [slide], buildings } as never)} /></MotionProvider>);
    expect(screen.getByText('Torre Uno')).toBeTruthy();
    expect(screen.queryByText('Torre Dos')).toBeNull();
  });

  it('en el celular parado usa las marcas de la foto para celular', () => {
    conPantalla(true);
    render(<MotionProvider><AerialView project={proyecto({ aerialSlides: [slide], buildings } as never)} /></MotionProvider>);
    expect(screen.getByText('Torre Dos')).toBeTruthy();
    expect(screen.queryByText('Torre Uno')).toBeNull();
  });

  it('sin foto para celular, el celular usa las de siempre', () => {
    conPantalla(true);
    const sinCelu = { ...slide, mobileImageUrl: undefined, mobileHotspots: undefined };
    const { container } = render(<MotionProvider><AerialView project={proyecto({ aerialSlides: [sinCelu], buildings } as never)} /></MotionProvider>);
    expect(container.querySelector('picture')).toBeNull();
    expect(screen.getByText('Torre Uno')).toBeTruthy();
  });
});

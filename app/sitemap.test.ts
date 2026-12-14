import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Project } from '@/types';

const h = vi.hoisted(() => ({ host: 'torre.plataforma.com', realContent: false }));
vi.mock('next/headers', () => ({ headers: async () => ({ get: () => h.host }) }));
vi.mock('@/data/project-repository', () => ({ getPublicProjectBySlug: vi.fn() }));
vi.mock('@/data/profile-repository', () => ({ getIndexableProfileHandles: vi.fn(async () => []) }));
vi.mock('@/lib/project-host', () => ({ resolveProjectSlugForHost: vi.fn(async () => 'torre') }));
vi.mock('@/lib/project-content', async () => {
  const real = await vi.importActual<typeof import('@/lib/project-content')>('@/lib/project-content');
  return {
    projectHasContent: (p: Parameters<typeof real.projectHasContent>[0]) =>
      h.realContent ? real.projectHasContent(p) : { facade: false, units: true, tour: false, amenities: false, location: false },
  };
});

import { getPublicProjectBySlug } from '@/data/project-repository';
import sitemap from './sitemap';

const project = (locales: Project['locales'], over: Record<string, unknown> = {}) =>
  ({ slug: 'torre', locales, projectType: 'duplex', saleMode: 'venta', siteDisplay: null, units: [], buildings: [{ id: 'b1', floors: [] }], ...over }) as unknown as Project;

beforeEach(() => {
  vi.mocked(getPublicProjectBySlug).mockReset();
  h.realContent = false;
});

describe('sitemap del proyecto', () => {
  it('con inglés activado suma las mismas páginas en /en', async () => {
    vi.mocked(getPublicProjectBySlug).mockResolvedValue(project(['es', 'en']));
    const urls = (await sitemap()).map((r) => r.url);
    expect(urls).toEqual([
      'https://torre.plataforma.com',
      'https://torre.plataforma.com/unidades',
      'https://torre.plataforma.com/edificio/b1',
      'https://torre.plataforma.com/en',
      'https://torre.plataforma.com/en/unidades',
      'https://torre.plataforma.com/en/edificio/b1',
    ]);
  });

  it('sin inglés, como siempre', async () => {
    vi.mocked(getPublicProjectBySlug).mockResolvedValue(project(['es']));
    const urls = (await sitemap()).map((r) => r.url);
    expect(urls.some((u) => u.includes('/en'))).toBe(false);
    expect(urls).toHaveLength(3);
  });
});

describe('sitemap con los interruptores del sitio', () => {
  const conPlano = { buildings: [{ id: 'b1', floors: [{ planImage: 'p.jpg' }] }] };

  it('sin /unidades con el listado apagado; sin /recorrido en un dúplex por defecto', async () => {
    h.realContent = true;
    const unit = { dbId: 'u1', buildingId: 'b1', id: 'A', modelName: 'A', tourData: { initialNodeId: 'a', nodes: [{ id: 'a', name: 'A', imageUrl: 'a.jpg' }] } };
    vi.mocked(getPublicProjectBySlug).mockResolvedValue(project(['es'], { ...conPlano, units: [unit], amenities: [], pointsOfInterest: [], aerialSlides: [], siteDisplay: { unitsList: false } }));
    const apagado = (await sitemap()).map((r) => r.url);
    expect(apagado.some((u) => u.endsWith('/unidades'))).toBe(false);
    expect(apagado.some((u) => u.endsWith('/recorrido'))).toBe(false);
    expect(apagado).toContain('https://torre.plataforma.com/edificio/b1');

    // Con el listado prendido (por defecto), /unidades vuelve.
    vi.mocked(getPublicProjectBySlug).mockResolvedValue(project(['es'], { ...conPlano, units: [unit], amenities: [], pointsOfInterest: [], aerialSlides: [] }));
    expect((await sitemap()).map((r) => r.url).some((u) => u.endsWith('/unidades'))).toBe(true);
  });
});

describe('sitemap con el plano conjunto activo', () => {
  it('lista solo el edificio del plano, no todos', async () => {
    const units = [{ dbId: 'u1', id: 'A', buildingId: 'b1' }, { dbId: 'u2', id: 'A', buildingId: 'b2' }];
    vi.mocked(getPublicProjectBySlug).mockResolvedValue(project(['es'], {
      units,
      buildings: [{ id: 'b1', floors: [] }, { id: 'b2', floors: [] }],
      siteDisplay: { unitsPlan: 'combined', combinedPlan: { imageUrl: 'p.jpg', units: { u1: { x: 1, y: 1 }, u2: { x: 2, y: 2 } } } },
    }));
    const urls = (await sitemap()).map((r) => r.url);
    expect(urls).toContain('https://torre.plataforma.com/edificio/b1');
    expect(urls.some((u) => u.endsWith('/edificio/b2'))).toBe(false);
  });
});

describe('sitemap del dominio raíz', () => {
  it('con la red social apagada lista los portfolios pero no /directorio', async () => {
    const { resolveProjectSlugForHost } = await import('@/lib/project-host');
    const { getIndexableProfileHandles } = await import('@/data/profile-repository');
    vi.mocked(resolveProjectSlugForHost).mockResolvedValueOnce(null);
    vi.mocked(getIndexableProfileHandles).mockResolvedValueOnce(['ana']);
    const urls = (await sitemap()).map((r) => r.url);
    expect(urls.some((u) => u.endsWith('/portfolio/ana'))).toBe(true);
    expect(urls.some((u) => u.endsWith('/directorio'))).toBe(false);
  });
});

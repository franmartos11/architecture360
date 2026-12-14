import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactElement } from 'react';
import type { Project } from '@/types';

vi.mock('server-only', () => ({}));
vi.mock('@/data/project-repository', () => ({ getSiteProjectBySlug: vi.fn() }));
vi.mock('@/lib/project-base-path', () => ({ getProjectBasePath: vi.fn(async () => '/proyecto/dx') }));
vi.mock('@/lib/i18n/server', () => ({ getLocale: vi.fn(async () => 'es'), getT: vi.fn(async () => (k: string) => k) }));
vi.mock('@/lib/i18n/alternates', () => ({ alternatesFor: vi.fn(async () => ({})) }));
vi.mock('@/lib/sun-position', () => ({ getSunAzimuths: vi.fn(() => null) }));
vi.mock('@/components/tour/ProjectTourWrapper', () => ({ default: () => null }));
// En Next real redirect/notFound lanzan: se imita con un centinela.
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => { throw new Error('NEXT_NOT_FOUND'); }),
  redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT:${to}`); }),
}));

import { getSiteProjectBySlug } from '@/data/project-repository';
import ProjectTourWrapper from '@/components/tour/ProjectTourWrapper';
import RecorridoPage from './page';

const tour = { initialNodeId: 'a', nodes: [{ id: 'a', name: 'A', imageUrl: 'a.jpg' }] };
const unit = (dbId: string, buildingId: string, tourData: unknown) =>
  ({ id: 'A', dbId, buildingId, modelName: 'Modelo único', floor: 1, totalArea: 80, status: 'available', tourData });

const project = (units: unknown[], over: Record<string, unknown> = {}) =>
  ({
    id: 'p', slug: 'dx', name: 'Dx', projectType: 'duplex', saleMode: 'venta', siteDisplay: null,
    buildings: [{ id: 'b1', floors: [] }, { id: 'b2', floors: [] }],
    units, commonAreasTour: null, projectTourSettings: null, amenities: [], ...over,
  }) as unknown as Project;

const render = (query: Record<string, string> = {}) =>
  RecorridoPage({ params: Promise.resolve({ slug: 'dx' }), searchParams: Promise.resolve(query) });

beforeEach(() => vi.mocked(getSiteProjectBySlug).mockReset());

describe('/recorrido con el recorrido del proyecto apagado', () => {
  it('con el recorrido apagado redirige a unitTourHref', async () => {
    vi.mocked(getSiteProjectBySlug).mockResolvedValue(project([unit('u1', 'b1', tour), unit('u2', 'b2', tour)]));
    await expect(render({ capitulo: 'modelo-unico' })).rejects.toThrow('NEXT_REDIRECT:/proyecto/dx/edificio/b1/unidad/A?tab=tour360');
  });

  it('con ?embed=true y apagado sigue sirviendo el capítulo', async () => {
    vi.mocked(getSiteProjectBySlug).mockResolvedValue(project([unit('u1', 'b1', tour), unit('u2', 'b2', tour)]));
    const el = await render({ embed: 'true', capitulo: 'b1-modelo-unico' }) as ReactElement<Record<string, unknown>>;
    // Es el visor del recorrido, en modo capítulo suelto y con el capítulo pedido.
    expect(el.type).toBe(ProjectTourWrapper);
    const chapters = el.props.chapters as { id: string }[];
    expect(el.props.mode).toBe('single');
    expect(el.props.embed).toBe(true);
    expect(chapters.length).toBe(1);
    expect(chapters[0].id).toBe('b1-modelo-unico');
    expect(el.props.initialChapterId).toBe('b1-modelo-unico');
  });

  it('con el recorrido apagado y sin 360 redirige a unitsPageHref', async () => {
    vi.mocked(getSiteProjectBySlug).mockResolvedValue(project([unit('u1', 'b1', null)]));
    await expect(render()).rejects.toThrow('NEXT_REDIRECT:/proyecto/dx/unidades');
  });
});

describe('/recorrido apagado con links a una amenity', () => {
  const amenTour = { initialNodeId: 'x', nodes: [{ id: 'x', name: 'Pileta', imageUrl: 'x.jpg' }] };
  const conAmenity = (over: Record<string, unknown> = {}) =>
    project([unit('u1', 'b1', tour), unit('u2', 'b2', tour)], {
      buildings: [{ id: 'b1', name: 'B1', floors: [], amenitiesTour: amenTour }, { id: 'b2', name: 'B2', floors: [] }],
      ...over,
    });

  it('un capítulo de amenities se sirve suelto, con el chrome normal (embed=false)', async () => {
    vi.mocked(getSiteProjectBySlug).mockResolvedValue(conAmenity());
    const el = await render({ capitulo: 'amenities-b1', escena: 'x' }) as ReactElement<Record<string, unknown>>;
    expect(el.type).toBe(ProjectTourWrapper);
    expect(el.props.mode).toBe('single');
    expect(el.props.embed).toBe(false);
    expect((el.props.chapters as { id: string }[]).map(c => c.id)).toEqual(['amenities-b1']);
    expect(el.props.initialNodeId).toBe('x');
  });

  it('un capítulo común o de tipología sigue redirigiendo', async () => {
    vi.mocked(getSiteProjectBySlug).mockResolvedValue(conAmenity({ commonAreasTour: { initialNodeId: 'c', nodes: [{ id: 'c', name: 'C', imageUrl: 'c.jpg' }] } }));
    await expect(render({ capitulo: 'espacios-comunes' })).rejects.toThrow('NEXT_REDIRECT:');
    await expect(render({ focus: 'c' })).rejects.toThrow('NEXT_REDIRECT:');
    await expect(render({ capitulo: 'b1-modelo-unico' })).rejects.toThrow('NEXT_REDIRECT:');
  });
});

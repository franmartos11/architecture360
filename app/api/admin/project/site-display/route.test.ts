import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({
  requireProjectAccess: vi.fn(),
  resolveRequestedProjectId: vi.fn(),
}));
vi.mock('@/data/project-repository', () => ({ loadProjectForTranslation: vi.fn() }));

import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { loadProjectForTranslation } from '@/data/project-repository';
import { GET } from './route';
import type { Project } from '@/types';

const unit = (id: string, dbId: string, buildingId: string) => ({ id, dbId, buildingId, modelName: 'Modelo A', floor: 1, totalArea: 40, status: 'available' });

const duplex = {
  slug: 'manantiales',
  projectType: 'duplex',
  saleMode: 'venta',
  siteDisplay: null,
  buildings: [{ id: 'b1', name: 'Dúplex 1', floors: [] }, { id: 'b2', name: 'Dúplex 2', floors: [{ planImage: 'https://a.com/p.jpg' }] }],
  units: [unit('Modelo A', 'u1', 'b1'), unit('Modelo A', 'u2', 'b2')],
} as unknown as Project;

async function get(project: Project, editor = false) {
  vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
  vi.mocked(requireProjectAccess).mockResolvedValue({ supabase: {}, user: { id: 'u' }, role: 'editor' } as never);
  vi.mocked(loadProjectForTranslation).mockResolvedValue(project);
  return GET(new Request(`http://localhost/api/admin/project/site-display${editor ? '?editor=1' : ''}`));
}

describe('GET /api/admin/project/site-display', () => {
  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockReset();
    vi.mocked(resolveRequestedProjectId).mockReset();
    vi.mocked(loadProjectForTranslation).mockReset();
  });

  it('sin sesión: 401', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await GET(new Request('http://localhost/x'))).status).toBe(401);
  });

  it('devuelve resolved con projectTour false en un dúplex sin site_display', async () => {
    const res = await get(duplex);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.siteDisplay).toBeNull();
    expect(body.resolved.projectTour).toBe(false);
    expect(body.resolved.unitsList).toBe(true);
    expect(body.hasPlan).toBe(true);
    expect(body.status.offered).toBe(true);
    expect(body.status.missingImage).toBe(true);
    expect(typeof body.buildingLabel).toBe('string');
    // Sin ?editor=1 no se mandan las unidades ni las imágenes.
    expect(body.units).toBeUndefined();
    expect(body.sourceImages).toBeUndefined();
  });

  it('status.unplaced con código y dúplex', async () => {
    const body = await (await get({
      ...duplex,
      siteDisplay: { unitsPlan: 'combined', combinedPlan: { imageUrl: 'https://a.com/c.jpg', units: { u1: { x: 1, y: 1 } } } },
    } as unknown as Project)).json();
    expect(body.status.missingImage).toBe(false);
    expect(body.status.unplaced).toEqual([{ dbId: 'u2', code: 'Modelo A', buildingName: 'Dúplex 2' }]);
  });

  it('suma units (con pastilla de su piso) y sourceImages para el editor del plano conjunto', async () => {
    const body = await (await get({
      ...duplex,
      buildings: [
        { id: 'b1', name: 'Dúplex 1', floors: [{ id: 'f1', planImage: 'https://a.com/d1.jpg', unitDots: [{ unitId: 'Modelo A', x: 10, y: 20 }] }] },
        { id: 'b2', name: 'Dúplex 2', floors: [{ id: 'f2', planImage: '', unitDots: [] }] },
      ],
      units: [{ ...unit('Modelo A', 'u1', 'b1'), floorId: 'f1' }, { ...unit('Modelo A', 'u2', 'b2'), floorId: 'f2' }],
      aerialSlides: [{ id: 'a1', imageUrl: 'https://a.com/aerea.jpg', label: 'Vista Norte', hotspots: [] }],
    } as unknown as Project, true)).json();
    expect(body.units[0]).toMatchObject({ dbId: 'u1', code: 'Modelo A', buildingId: 'b1', buildingName: 'Dúplex 1', dot: { x: 10, y: 20 } });
    expect(body.units[1].dot).toBeUndefined();
    expect(body.sourceImages).toEqual([
      { url: 'https://a.com/d1.jpg', label: 'Dúplex 1', buildingId: 'b1' },
      { url: 'https://a.com/aerea.jpg', label: 'Vista Norte' },
    ]);
  });
});

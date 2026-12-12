import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/supabase/require-project-access', () => ({ resolveActiveProjectId: vi.fn() }));
vi.mock('@/lib/provision-structure', () => ({ provisionSingleUnitStructure: vi.fn() }));
vi.mock('@/lib/company/quota-request', () => ({ loadPendingQuotaRequest: vi.fn() }));
vi.mock('@/lib/company/primeros-pasos-data', () => ({ loadPrimerosPasos: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/company/server', async () => {
  const actual = await vi.importActual<typeof import('@/lib/company/server')>('@/lib/company/server');
  return { ...actual, getWorkingCompany: vi.fn() };
});

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getWorkingCompany } from '@/lib/company/server';
import { resolveActiveProjectId } from '@/lib/supabase/require-project-access';
import { provisionSingleUnitStructure } from '@/lib/provision-structure';
import { loadPendingQuotaRequest } from '@/lib/company/quota-request';
import { mockSupabase, jsonRequest } from '@/lib/test-helpers/supabase-mock';
import { GET, POST } from './route';

// La base todavía sin company_project_stats: los conteos salen de las filas (la forma de antes).
const sinFuncion = () => mockSupabase({ rpc: [{ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }] });

const company = { id: 'c1', name: 'Acme', status: 'approved' as const, maxProjects: 5, role: 'administrador' as const };
function asCompany(role: 'administrador' | 'gestor' | 'editor' = 'administrador', user = { id: 'user-1' }) {
  vi.mocked(getWorkingCompany).mockResolvedValue({ user, company: { ...company, role } } as never);
}

describe('GET /api/admin/projects', () => {
  beforeEach(() => {
    vi.mocked(createClient).mockReset();
    vi.mocked(createAdminClient).mockReset().mockImplementation(() => sinFuncion() as never);
    vi.mocked(resolveActiveProjectId).mockReset();
    asCompany();
  });

  it('sin sesión: 401', async () => {
    const supabase = mockSupabase({ user: null, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('error al listar los proyectos: 500', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [{ error: { message: 'db down' } }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(500);
  });

  it('sin proyectos: no consulta leads ni conteos y devuelve lista vacía', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [{ data: [] }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ projects: [], activeProjectId: null, company: { name: 'Acme', maxProjects: 5, projectCount: 0, role: 'administrador' }, quotaRequest: null, primerosPasos: null });
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it('con proyectos: enriquece cada uno con sus leads pendientes y unidades, y marca el activo', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [{ id: 'project-1', name: 'Torre del Mar', created_at: '2026-02-01' }, { id: 'project-2', name: 'Casa Roble', created_at: '2026-01-01' }] }, // .from('projects') de la empresa
        { data: [{ project_id: 'project-1', hostname: 'www.torre.com' }] }, // .from('project_domains') activos
        { data: [{ project_id: 'project-1' }, { project_id: 'project-1' }] }, // .from('leads') status=nuevo
        { data: [{ project_id: 'project-1' }] }, // .from('leads') con el próximo paso vencido
        { data: [] }, // .from('amenities')
        { data: [] }, // .from('aerial_slides')
        { data: [] }, // .from('points_of_interest')
        { data: [] }, // .from('project_collaborators')
        { data: [{ floors: { buildings: { project_id: 'project-1' } } }, { floors: { buildings: { project_id: 'project-1' } } }] }, // .from('units') con el proyecto anidado
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(resolveActiveProjectId).mockResolvedValue('project-1');

    const res = await GET();
    expect(res.status).toBe(200);
    // Sin type/saleMode en el mock, getProjectTypeConfig cae a los defaults
    // (edificio/venta) — de ahí el total=7: la portada más 6 secciones (about/team/
    // amenities/masterplan/typologies/location; before_after/process quedan afuera
    // por no ser showcase). Solo viaja lo que usan la tarjeta y Portfolio (no created_at).
    expect(await res.json()).toEqual({
      projects: [
        { id: 'project-1', name: 'Torre del Mar', role: 'dueño', customDomain: 'www.torre.com', pendingLeadsCount: 2, overdueLeadsCount: 1, unitsCount: 2, progress: { done: 1, total: 7 }, missing: ['Portada', 'Sobre el proyecto', 'Equipo', 'Amenidades', 'Explorar 3D', 'Ubicación'], publishMissing: ['Imagen principal (vista aérea)'] },
        { id: 'project-2', name: 'Casa Roble', role: 'dueño', customDomain: null, pendingLeadsCount: 0, overdueLeadsCount: 0, unitsCount: 0, progress: { done: 0, total: 7 }, missing: ['Portada', 'Sobre el proyecto', 'Equipo', 'Amenidades', 'Explorar 3D', 'Tipologías / unidades', 'Ubicación'], publishMissing: ['Imagen principal (vista aérea)', 'Al menos una unidad cargada'] },
      ],
      activeProjectId: 'project-1',
      company: { name: 'Acme', maxProjects: 5, projectCount: 2, role: 'administrador' },
      quotaRequest: null,
      primerosPasos: null,
    });
    // Las vencidas, como el filtro "Paso vencido" de Consultas: cualquier etapa sin descartar, antes de hoy.
    const vencidasQuery = supabase.from.mock.results[3].value;
    expect(supabase.from.mock.calls[3][0]).toBe('leads');
    expect(vencidasQuery.lt).toHaveBeenCalledWith('next_step_at', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(vencidasQuery.is).toHaveBeenCalledWith('discarded_at', null);
    expect(vencidasQuery.eq).not.toHaveBeenCalledWith('status', expect.anything());
  });

  const emptyCounts = [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }]; // amenities, aerial_slides, points_of_interest, project_collaborators, units
  const sinVencidas = { data: [] }; // leads con el próximo paso vencido

  it('administrador: lista solo los proyectos de la empresa, con rol dueño', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [{ id: 'project-1', name: 'Torre del Mar', created_at: '2026-02-01', owner_id: 'user-2' }] },
        { data: [] }, // project_domains
        { data: [{ project_id: 'project-1' }] }, // leads (gestor o más: se consultan)
        sinVencidas,
        ...emptyCounts,
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

    const res = await GET();
    expect(res.status).toBe(200);
    const { projects } = await res.json();
    expect(projects.map((p: { id: string; role: string }) => [p.id, p.role])).toEqual([['project-1', 'dueño']]);
    expect(projects[0].pendingLeadsCount).toBe(1);
    const projectsQuery = supabase.from.mock.results[0].value as { eq: ReturnType<typeof vi.fn> };
    expect(projectsQuery.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(supabase.from.mock.calls.map((c: unknown[]) => c[0])).not.toContain('project_members');
  });

  it('más de 1000 filas: pagina y cuenta todas (PostgREST corta en 1000)', async () => {
    const mil = (n: number, project_id: string) => Array.from({ length: n }, () => ({ project_id }));
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [{ id: 'project-1', name: 'Torre del Mar', created_at: '2026-02-01' }] },
        { data: [] }, // project_domains
        { data: mil(1000, 'project-1') }, // leads, página 1
        sinVencidas,
        { data: [] }, { data: [] }, { data: [] }, { data: [] }, // amenities, aerial_slides, points_of_interest, project_collaborators
        { data: Array.from({ length: 1000 }, () => ({ floors: { buildings: { project_id: 'project-1' } } })) }, // units, página 1
        { data: mil(3, 'project-1') }, // leads, página 2
        { data: Array.from({ length: 250 }, () => ({ floors: { buildings: { project_id: 'project-1' } } })) }, // units, página 2
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

    const { projects } = await (await GET()).json();
    expect(projects[0].pendingLeadsCount).toBe(1003);
    expect(projects[0].unitsCount).toBe(1250);
    const unitsQuery = supabase.from.mock.results[supabase.from.mock.calls.findIndex((c: unknown[]) => c[0] === 'units')].value;
    expect(unitsQuery.in).toHaveBeenCalledWith('floors.buildings.project_id', ['project-1']);
  });

  describe('pedido de cupo', () => {
    const unProyecto = () => {
      const supabase = mockSupabase({
        user: { id: 'user-1' },
        results: [{ data: [{ id: 'project-1', name: 'Torre', created_at: '2026-02-01' }] }, { data: [] }, { data: [] }, sinVencidas, ...emptyCounts],
      });
      vi.mocked(createClient).mockResolvedValue(supabase as never);
      vi.mocked(resolveActiveProjectId).mockResolvedValue(null);
    };
    const lleno = (role: 'administrador' | 'gestor' = 'administrador', extra: Record<string, unknown> = {}) =>
      vi.mocked(getWorkingCompany).mockResolvedValue({ user: { id: 'user-1' }, company: { ...company, maxProjects: 1, role }, ...extra } as never);

    it('con el cupo lleno, el administrador recibe el pedido pendiente con la lista', async () => {
      const pedido = { id: 'q1', requestedMax: 3, note: null, createdAt: '2026-12-10T10:00:00Z' };
      vi.mocked(loadPendingQuotaRequest).mockReset().mockResolvedValue(pedido);
      lleno();
      unProyecto();
      expect((await (await GET()).json()).quotaRequest).toEqual(pedido);
      expect(loadPendingQuotaRequest).toHaveBeenCalledWith('c1');
    });

    it('con lugar libre, sin ser administrador o en modo soporte: no se busca', async () => {
      vi.mocked(loadPendingQuotaRequest).mockReset();
      unProyecto();
      expect((await (await GET()).json()).quotaRequest).toBeNull(); // 1 de 5
      lleno('gestor');
      unProyecto();
      expect((await (await GET()).json()).quotaRequest).toBeNull();
      lleno('administrador', { support: true });
      unProyecto();
      expect((await (await GET()).json()).quotaRequest).toBeNull();
      expect(loadPendingQuotaRequest).not.toHaveBeenCalled();
    });

    it('si falla al leerlo: la lista sale igual, sin pedido', async () => {
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(loadPendingQuotaRequest).mockReset().mockRejectedValue(new Error('boom'));
      lleno();
      unProyecto();
      const res = await GET();
      expect(res.status).toBe(200);
      expect((await res.json()).quotaRequest).toBeNull();
      err.mockRestore();
    });
  });

  it('editor: rol editor y no consulta leads', async () => {
    asCompany('editor');
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [{ id: 'project-2', name: 'Casa Roble', created_at: '2026-03-01' }] },
        { data: [] }, // project_domains
        ...emptyCounts, // sin la consulta de leads
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

    const res = await GET();
    expect(res.status).toBe(200);
    const tables = supabase.from.mock.calls.map((c: unknown[]) => c[0]);
    expect(tables).not.toContain('leads');
    expect(tables).not.toContain('project_comments'); // los comentarios no se muestran: no se piden
    const body = await res.json();
    expect(body.projects[0].role).toBe('editor');
    expect(body.projects[0].pendingLeadsCount).toBe(0);
    expect(body.company.role).toBe('editor');
  });

  describe('con company_project_stats en la base', () => {
    const stats = (rows: Record<string, unknown>[]) => {
      const admin = mockSupabase({ rpc: [{ data: rows }] });
      vi.mocked(createAdminClient).mockReset().mockReturnValue(admin as never);
      return admin;
    };

    it('una sola llamada cuenta todo: no baja filas de unidades, consultas ni secciones', async () => {
      const admin = stats([
        { project_id: 'project-1', units: '1250', new_leads: 3, has_amenities: true, has_aerial: false, has_poi_image: true, has_collaborators: false },
      ]);
      const supabase = mockSupabase({
        user: { id: 'user-1' },
        results: [
          { data: [{ id: 'project-1', name: 'Torre del Mar', created_at: '2026-02-01', masterplan_image: 'x.jpg' }] },
          { data: [] }, // project_domains
        ],
      });
      vi.mocked(createClient).mockResolvedValue(supabase as never);
      vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

      const { projects } = await (await GET()).json();
      expect(projects[0]).toMatchObject({ unitsCount: 1250, pendingLeadsCount: 3, missing: ['Sobre el proyecto', 'Equipo', 'Explorar 3D'] });
      expect(supabase.from.mock.calls.map((c: unknown[]) => c[0])).toEqual(['projects', 'project_domains']);
      expect(admin.rpc).toHaveBeenCalledWith('company_project_stats', { p_project_ids: ['project-1'], p_lead_project_ids: ['project-1'], p_today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    });

    it('editor: la función no cuenta consultas (sin proyectos de consultas)', async () => {
      asCompany('editor');
      const admin = stats([{ project_id: 'project-1', units: 2, new_leads: 0, has_amenities: false, has_aerial: false, has_poi_image: false, has_collaborators: false }]);
      const supabase = mockSupabase({ user: { id: 'user-1' }, results: [{ data: [{ id: 'project-1', name: 'A' }] }, { data: [] }] });
      vi.mocked(createClient).mockResolvedValue(supabase as never);
      vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

      const { projects } = await (await GET()).json();
      expect(projects[0].pendingLeadsCount).toBe(0);
      expect(admin.rpc).toHaveBeenCalledWith('company_project_stats', { p_project_ids: ['project-1'], p_lead_project_ids: [], p_today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    });

    it('consultas con el paso vencido y "Editado" con la última edición de lo que cuelga del proyecto', async () => {
      stats([
        { project_id: 'project-1', units: 0, new_leads: 0, overdue_leads: '4', has_amenities: false, has_aerial: false, has_poi_image: false, has_collaborators: false, edited_at: '2026-12-10T12:00:00.5+00:00' },
        { project_id: 'project-2', units: 0, new_leads: 0, overdue_leads: 0, has_amenities: false, has_aerial: false, has_poi_image: false, has_collaborators: false, edited_at: '2026-11-01T00:00:00+00:00' },
      ]);
      const supabase = mockSupabase({
        user: { id: 'user-1' },
        results: [
          { data: [
            { id: 'project-1', name: 'A', created_at: '2026-02-01', updated_at: '2026-12-10T12:00:00+00:00' },
            { id: 'project-2', name: 'B', created_at: '2026-01-01', updated_at: '2026-12-01T00:00:00+00:00' },
          ] },
          { data: [] }, // project_domains
        ],
      });
      vi.mocked(createClient).mockResolvedValue(supabase as never);
      vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

      const { projects } = await (await GET()).json();
      // A: lo de adentro es más nuevo que la fila; B: la fila es más nueva.
      expect(projects.map((p: { overdueLeadsCount: number; updated_at: string }) => [p.overdueLeadsCount, p.updated_at])).toEqual([
        [4, '2026-12-10T12:00:00.5+00:00'],
        [0, '2026-12-01T00:00:00+00:00'],
      ]);
    });

    it('si la función falla por otra cosa: lo registra y cuenta con las filas', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const admin = mockSupabase({ rpc: [{ data: null, error: { code: '57014', message: 'timeout' } }] });
      vi.mocked(createAdminClient).mockReset().mockReturnValue(admin as never);
      const supabase = mockSupabase({
        user: { id: 'user-1' },
        results: [
          { data: [{ id: 'project-1', name: 'Torre del Mar' }] },
          { data: [] }, // project_domains
          { data: [{ project_id: 'project-1' }] }, // leads
          sinVencidas,
          ...emptyCounts.slice(0, 4),
          { data: [{ floors: { buildings: { project_id: 'project-1' } } }] }, // units
        ],
      });
      vi.mocked(createClient).mockResolvedValue(supabase as never);
      vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

      const { projects } = await (await GET()).json();
      expect(projects[0]).toMatchObject({ pendingLeadsCount: 1, unitsCount: 1 });
      expect(spy).toHaveBeenCalledWith('[loadProjectStats] company_project_stats', expect.objectContaining({ code: '57014' }));
      spy.mockRestore();
    });
  });

  it('sin empresa: lista vacía y company null, sin consultar proyectos', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({ user: { id: 'user-1' }, company: null } as never);
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ projects: [], activeProjectId: null, company: null });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('modo soporte en una empresa bloqueada: lista sus proyectos igual', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({
      user: { id: 'fran' },
      company: { id: 'c9', name: 'Otra', status: 'blocked', maxProjects: 2, role: 'administrador' },
      support: { id: 's1', companyId: 'c9', companyName: 'Otra', companyStatus: 'blocked', maxProjects: 2, expiresAt: '2026-12-10T05:00:00Z' },
    } as never);
    const supabase = mockSupabase({ user: { id: 'fran' }, results: [{ error: { message: 'db down' } }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // Llega a consultar los proyectos (el error lo prueba) y filtra por la empresa de la sesión.
    expect((await GET()).status).toBe(500);
    expect(supabase.from.mock.results[0].value.eq).toHaveBeenCalledWith('company_id', 'c9');
  });

  it('empresa no aprobada: lista vacía con company completo, sin consultar proyectos', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({ user: { id: 'user-1' }, company: { ...company, status: 'pending' } } as never);
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(resolveActiveProjectId).mockResolvedValue(null);

    const body = await (await GET()).json();
    expect(body.projects).toEqual([]);
    expect(body.company).toEqual({ name: 'Acme', maxProjects: 5, projectCount: 0, role: 'administrador' });
    expect(supabase.from).not.toHaveBeenCalled();
  });
});

describe('GET /api/admin/projects: dominio propio', () => {
  beforeEach(() => {
    vi.mocked(createClient).mockReset();
    vi.mocked(createAdminClient).mockReset().mockImplementation(() => sinFuncion() as never);
    vi.mocked(resolveActiveProjectId).mockReset();
    asCompany();
  });

  it('si la tabla project_domains no existe todavía (schema sin aplicar) o falla: la lista sigue andando, sin dominio', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [{ id: 'project-1', name: 'Torre del Mar' }] }, // .from('projects')
        { data: null, error: { message: "Could not find the table 'public.project_domains'" } }, // project_domains
        { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, // leads…units
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(resolveActiveProjectId).mockResolvedValue('project-1');

    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).projects[0].customDomain).toBeNull();
  });

  it('con más de un dominio activo en un proyecto: muestra el más antiguo', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [{ id: 'project-1', name: 'Torre del Mar' }] },
        { data: [{ project_id: 'project-1', hostname: 'www.torre.com' }, { project_id: 'project-1', hostname: 'torre.com' }] }, // ya vienen por created_at asc
        { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, // leads…units
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(resolveActiveProjectId).mockResolvedValue('project-1');

    expect((await (await GET()).json()).projects[0].customDomain).toBe('www.torre.com');
  });
});

describe('POST /api/admin/projects', () => {
  beforeEach(() => {
    vi.mocked(createClient).mockReset();
    asCompany();
    vi.mocked(provisionSingleUnitStructure).mockReset().mockResolvedValue({ buildingId: 'b-1', floorId: 'f-1', unitId: 'u-1' });
  });

  it('sin sesión: 401', async () => {
    const supabase = mockSupabase({ user: null, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre del Mar' }));
    expect(res.status).toBe(401);
  });

  it('sin empresa: 403', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({ user: { id: 'user-1' }, company: null } as never);
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre del Mar' }));
    expect(res.status).toBe(403);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('modo soporte: 403 sin crear nada', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({
      user: { id: 'fran' },
      company: { id: 'c9', name: 'Otra', status: 'approved', maxProjects: 2, role: 'administrador' },
      support: { id: 's1', companyId: 'c9', companyName: 'Otra', companyStatus: 'blocked', maxProjects: 2, expiresAt: '2026-12-10T05:00:00Z' },
    } as never);
    const supabase = mockSupabase({ user: { id: 'fran' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre del Mar' }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/modo soporte/);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('un editor de la empresa: 403', async () => {
    asCompany('editor');
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre del Mar' }));
    expect(res.status).toBe(403);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('CUPO_AGOTADO del trigger: 403 con el texto de cupo', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [{ data: [] }, { error: { code: 'P0001', message: 'CUPO_AGOTADO' } }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre del Mar' }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(
      `Llegaste al límite de ${company.maxProjects} proyectos de tu empresa. Escribinos para ampliarlo.`
    );
  });

  it('alta ok: inserta con company_id y owner_id', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [{ data: [] }, { data: { id: 'project-1', slug: 'torre', name: 'Torre', project_type: 'edificio', sale_mode: 'venta', published: false }, error: null }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre' }));
    expect(res.status).toBe(201);
    const insertSpy = (supabase.from.mock.results[1].value as { insert: ReturnType<typeof vi.fn> }).insert;
    expect(insertSpy.mock.calls[0][0]).toMatchObject({ company_id: 'c1', owner_id: 'user-1' });
  });

  it('sin name: 400 antes de tocar la base', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', {}));
    expect(res.status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('projectType fuera del catálogo: 400', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'X', projectType: 'rascacielos' }));
    expect(res.status).toBe(400);
  });

  it('saleMode fuera del catálogo: 400', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'X', saleMode: 'alquiler' }));
    expect(res.status).toBe(400);
  });

  it('combinación forma+propósito inválida (ej. "unico" + "venta"): 400', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Museo', projectType: 'unico', saleMode: 'venta' }));
    expect(res.status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('slug repetido (23505): 409', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [] }, // ensureUniqueSlug: sin colisiones -> igual intenta insertar con ese slug
        { error: { code: '23505', message: 'duplicate' } }, // insert falla igual (carrera)
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre del Mar' }));
    expect(res.status).toBe(409);
  });

  it('error genérico al insertar: 500', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [{ data: [] }, { error: { message: 'insert failed' } }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre del Mar' }));
    expect(res.status).toBe(500);
  });

  it('alta de un edificio (tiene paso de unidades): no auto-provisiona nada', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [] }, // ensureUniqueSlug
        { data: { id: 'project-1', slug: 'torre-del-mar', name: 'Torre del Mar', project_type: 'edificio', sale_mode: 'venta' }, error: null },
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre del Mar' }));
    expect(res.status).toBe(201);
    expect(provisionSingleUnitStructure).not.toHaveBeenCalled();
  });

  it('alta de una casa (sin paso de unidades): auto-provisiona building+piso+unidad', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [] }, // ensureUniqueSlug
        { data: { id: 'project-1', slug: 'mi-casa', name: 'Mi Casa', project_type: 'casa', sale_mode: 'venta' }, error: null },
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Mi Casa', projectType: 'casa' }));
    expect(res.status).toBe(201);
    expect(provisionSingleUnitStructure).toHaveBeenCalledWith(supabase, { projectId: 'project-1', name: 'Mi Casa' });
  });

  it('alta: el proyecto nuevo arranca como borrador (published: false)', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [] }, // ensureUniqueSlug
        { data: { id: 'project-1', slug: 'torre-del-mar', name: 'Torre del Mar', project_type: 'edificio', sale_mode: 'venta', published: false }, error: null },
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Torre del Mar' }));
    expect(res.status).toBe(201);
    // from.mock.results[1] es la llamada a .from('projects') para el insert
    const insertSpy = (supabase.from.mock.results[1].value as { insert: ReturnType<typeof vi.fn> }).insert;
    expect(insertSpy.mock.calls[0][0]).toMatchObject({ published: false });
  });

  it('si la auto-provisión de la casa falla, el proyecto igual queda creado (red de seguridad del wizard)', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: [] },
        { data: { id: 'project-1', slug: 'mi-casa', name: 'Mi Casa', project_type: 'casa', sale_mode: 'venta' }, error: null },
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(provisionSingleUnitStructure).mockRejectedValue(new Error('boom'));

    const res = await POST(jsonRequest('http://localhost/api/admin/projects', { name: 'Mi Casa', projectType: 'casa' }));
    expect(res.status).toBe(201);
  });
});

describe('POST /api/admin/projects: forma del body', () => {
  beforeEach(() => {
    vi.mocked(createClient).mockReset();
    asCompany();
  });

  it.each([
    ['name como objeto', { name: { $ne: null } }],
    ['name gigante', { name: 'x'.repeat(501) }],
    ['projectType como número', { name: 'Torre', projectType: 7 }],
  ])('400 con %s, sin tocar la base', async (_n, body) => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    const res = await POST(jsonRequest('http://localhost/api/admin/projects', body));
    expect(res.status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('un body que no es JSON: 400 (antes era un 500)', async () => {
    vi.mocked(createClient).mockResolvedValue(mockSupabase({ user: { id: 'user-1' }, results: [] }) as never);
    expect((await POST(new Request('http://localhost/api/admin/projects', { method: 'POST', body: '{roto' }))).status).toBe(400);
  });
});


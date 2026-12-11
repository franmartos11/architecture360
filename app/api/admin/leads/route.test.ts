import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({
  requireProjectAccess: vi.fn(),
  resolveRequestedProjectId: vi.fn(),
}));

import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

function get(url: string) {
  return new Request(url);
}

describe('GET /api/admin/leads', () => {
  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockReset();
    vi.mocked(resolveRequestedProjectId).mockReset();
  });

  it('sin proyecto activo: 404, sin chequear acceso', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue(null);

    const res = await GET(get('http://localhost/api/admin/leads'));
    expect(res.status).toBe(404);
    expect(requireProjectAccess).not.toHaveBeenCalled();
  });

  it('pide el rol mínimo gestor', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    await GET(get('http://localhost/api/admin/leads'));
    expect(requireProjectAccess).toHaveBeenCalledWith('project-1', expect.objectContaining({ minRole: 'gestor' }));
  });

  it('la lista va con columnas explícitas: sin ip_address', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    const supabase = mockSupabase({ results: [{ data: [] }] });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase } as never);

    await GET(get('http://localhost/api/admin/leads'));
    const columnas = supabase.from.mock.results[0].value.select.mock.calls[0][0] as string;
    expect(columnas).not.toBe('*');
    expect(columnas).not.toContain('ip_address');
    expect(columnas).toContain('calificacion');
  });

  it('sin acceso al proyecto activo: 401', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    vi.mocked(requireProjectAccess).mockResolvedValue(null);

    const res = await GET(get('http://localhost/api/admin/leads'));
    expect(res.status).toBe(401);
  });

  it('con acceso: devuelve los leads del proyecto activo', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    const supabase = mockSupabase({ results: [{ data: [{ id: 'lead-1' }, { id: 'lead-2' }] }] });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);

    const res = await GET(get('http://localhost/api/admin/leads'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ id: 'lead-1' }, { id: 'lead-2' }]);
  });

  it('sin leads todavía: []', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    const supabase = mockSupabase({ results: [{ data: null }] });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);

    const res = await GET(get('http://localhost/api/admin/leads'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('error de la base: 500 con el mensaje', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    const supabase = mockSupabase({ results: [{ error: { message: 'db down' } }] });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);

    const res = await GET(get('http://localhost/api/admin/leads'));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('No se pudo completar la operación. Probá de nuevo en un rato.'); // no filtra el mensaje de la base
  });

  describe('?count=1&since=', () => {
    function withCount(count: number | null, error: unknown = null) {
      vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
      const supabase = mockSupabase({ results: [{ count, error }] });
      vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);
      return supabase;
    }

    it('devuelve solo el conteo (no la lista) de leads posteriores a since', async () => {
      const supabase = withCount(4);
      const since = new Date('2026-01-01T12:00:00Z').getTime();

      const res = await GET(get(`http://localhost/api/admin/leads?count=1&since=${since}`));

      expect(await res.json()).toEqual({ count: 4 });
      const chain = supabase.from.mock.results[0].value;
      expect(chain.select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
      expect(chain.eq).toHaveBeenCalledWith('project_id', 'project-1');
      expect(chain.gt).toHaveBeenCalledWith('created_at', '2026-01-01T12:00:00.000Z');
    });

    it('since ausente o basura: cuenta desde el principio de los tiempos, no tira', async () => {
      const supabase = withCount(0);
      const res = await GET(get('http://localhost/api/admin/leads?count=1&since=abc'));
      expect(res.status).toBe(200);
      expect(supabase.from.mock.results[0].value.gt).toHaveBeenCalledWith('created_at', '1970-01-01T00:00:00.000Z');
    });

    it('count null (sin filas) se informa como 0', async () => {
      withCount(null);
      expect(await (await GET(get('http://localhost/api/admin/leads?count=1'))).json()).toEqual({ count: 0 });
    });

    it('error de la base: 500 genérico, sin filtrar el mensaje', async () => {
      withCount(null, { message: 'relation "leads" does not exist' });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await GET(get('http://localhost/api/admin/leads?count=1'));
      expect(res.status).toBe(500);
      expect(JSON.stringify(await res.json())).not.toContain('relation');
    });
  });

  describe('?count=1&since=', () => {
    function withCount(count: number | null, error: unknown = null) {
      vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
      const supabase = mockSupabase({ results: [{ count, error }] });
      vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);
      return supabase;
    }

    it('devuelve solo el conteo (no la lista) de leads posteriores a since', async () => {
      const supabase = withCount(4);
      const since = new Date('2026-01-01T12:00:00Z').getTime();

      const res = await GET(get(`http://localhost/api/admin/leads?count=1&since=${since}`));

      expect(await res.json()).toEqual({ count: 4 });
      const chain = supabase.from.mock.results[0].value;
      expect(chain.select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
      expect(chain.eq).toHaveBeenCalledWith('project_id', 'project-1');
      expect(chain.gt).toHaveBeenCalledWith('created_at', '2026-01-01T12:00:00.000Z');
    });

    it('since ausente o basura: cuenta desde el principio de los tiempos, no tira', async () => {
      const supabase = withCount(0);
      const res = await GET(get('http://localhost/api/admin/leads?count=1&since=abc'));
      expect(res.status).toBe(200);
      expect(supabase.from.mock.results[0].value.gt).toHaveBeenCalledWith('created_at', '1970-01-01T00:00:00.000Z');
    });

    it('count null (sin filas) se informa como 0', async () => {
      withCount(null);
      expect(await (await GET(get('http://localhost/api/admin/leads?count=1'))).json()).toEqual({ count: 0 });
    });

    it('error de la base: 500 genérico, sin filtrar el mensaje', async () => {
      withCount(null, { message: 'relation "leads" does not exist' });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await GET(get('http://localhost/api/admin/leads?count=1'));
      expect(res.status).toBe(500);
      expect(JSON.stringify(await res.json())).not.toContain('relation');
    });
  });

  describe('lista acotada', () => {
    const ID = '22222222-2222-4222-8222-222222222222';
    function setup(results: NonNullable<Parameters<typeof mockSupabase>[0]>['results']) {
      vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
      const supabase = mockSupabase({ results });
      vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);
      return supabase;
    }

    it('sin parámetros: las 50 más recientes, sin las descartadas', async () => {
      const supabase = setup([{ data: [] }]);
      await GET(get('http://localhost/api/admin/leads'));
      const q = supabase.from.mock.results[0].value;
      expect(q.is).toHaveBeenCalledWith('discarded_at', null);
      expect(q.order).toHaveBeenCalledWith('created_at', { ascending: false });
      expect(q.limit).toHaveBeenCalledWith(50);
    });

    it('?limit= respeta lo pedido hasta 200; uno inválido vuelve a 50', async () => {
      for (const [qs, n] of [['5', 5], ['5000', 200], ['abc', 50], ['-3', 50]] as const) {
        const supabase = setup([{ data: [] }]);
        await GET(get(`http://localhost/api/admin/leads?limit=${qs}`));
        expect(supabase.from.mock.results[0].value.limit).toHaveBeenCalledWith(n);
      }
    });

    it('?id= trae ese lead del proyecto; mal formado 400, de otro proyecto 404', async () => {
      let supabase = setup([{ data: { id: ID } }]);
      const ok = await GET(get(`http://localhost/api/admin/leads?id=${ID}`));
      expect(await ok.json()).toEqual({ lead: { id: ID } });
      expect(supabase.from.mock.results[0].value.eq).toHaveBeenCalledWith('project_id', 'project-1');
      supabase = setup([]);
      expect((await GET(get('http://localhost/api/admin/leads?id=nope'))).status).toBe(400);
      expect(supabase.from).not.toHaveBeenCalled();
      setup([{ data: null }]);
      expect((await GET(get(`http://localhost/api/admin/leads?id=${ID}`))).status).toBe(404);
    });

    it('?con_charla=1: los que tienen charla anotada más los que una charla apunta, sin repetir', async () => {
      const supabase = setup([
        { data: [{ id: 'l1', wa_conversacion_id: 'c1' }] },
        { data: [{ lead_id: 'l1' }, { lead_id: 'l2' }, { lead_id: 'l2' }] },
        { data: [{ id: 'l2', wa_conversacion_id: null }] },
      ]);
      const res = await GET(get('http://localhost/api/admin/leads?con_charla=1'));
      expect((await res.json()).map((l: { id: string }) => l.id)).toEqual(['l1', 'l2']);
      expect(supabase.from.mock.results[0].value.not).toHaveBeenCalledWith('wa_conversacion_id', 'is', null);
      expect(supabase.from).toHaveBeenNthCalledWith(2, 'wa_conversaciones');
      expect(supabase.from.mock.results[2].value.in).toHaveBeenCalledWith('id', ['l2']);
    });

    it('?relacionadas=: las otras consultas de la misma persona en el proyecto', async () => {
      const otra = { id: 'l9', phone: '0351 15 555-1234', email: null, created_at: '2026-12-01T00:00:00Z' };
      const supabase = setup([
        { data: { id: ID, phone: '+54 9 351 555-1234', email: null } },
        { data: [{ id: ID, phone: '+54 9 351 555-1234', email: null, created_at: '2026-12-09T00:00:00Z' }, otra] },
      ]);
      const res = await GET(get(`http://localhost/api/admin/leads?relacionadas=${ID}`));
      expect(await res.json()).toEqual({ leads: [otra] });
      expect(supabase.from.mock.results[1].value.in).toHaveBeenCalledWith('project_id', ['project-1']);
      expect(supabase.from.mock.results[1].value.in).toHaveBeenCalledWith('phone_tail', ['551234']);
    });

    it('?relacionadas=: mal formado 400, que no es del proyecto 404', async () => {
      const supabase = setup([]);
      expect((await GET(get('http://localhost/api/admin/leads?relacionadas=x'))).status).toBe(400);
      expect(supabase.from).not.toHaveBeenCalled();
      setup([{ data: null }]);
      expect((await GET(get(`http://localhost/api/admin/leads?relacionadas=${ID}`))).status).toBe(404);
    });
  });
});

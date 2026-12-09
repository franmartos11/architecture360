import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-admin', () => ({ requireAdminUser: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/company/server', () => ({ getMyCompany: vi.fn() }));

import { requireAdminUser } from '@/lib/supabase/require-admin';
import { createClient } from '@/lib/supabase/server';
import { getMyCompany } from '@/lib/company/server';
import { mockSupabase, jsonRequest } from '@/lib/test-helpers/supabase-mock';
import { GET, POST } from './route';

describe('GET /api/admin/saved-themes', () => {
  beforeEach(() => {
    vi.mocked(requireAdminUser).mockReset();
    vi.mocked(createClient).mockReset();
    vi.mocked(getMyCompany).mockReset();
    vi.mocked(getMyCompany).mockResolvedValue({ user: { id: 'user-1' }, company: { id: 'c1' } } as never);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue(null as never);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('devuelve los temas guardados del dueño', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [{ data: [{ id: 'theme-1', name: 'Oscuro' }] }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ themes: [{ id: 'theme-1', name: 'Oscuro' }] });
  });

  it('con empresa: lo de la empresa y lo propio sin company_id (legacy)', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [{ data: [] }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    await GET();
    const query = supabase.from.mock.results[0].value;
    // Lo de la empresa, más lo propio de antes de migrar (sin company_id).
    expect(query.or).toHaveBeenCalledWith('company_id.eq.c1,and(company_id.is.null,owner_id.eq.user-1)');
    expect(query.eq).not.toHaveBeenCalledWith('owner_id', 'user-1');
  });

  it('sin empresa: filtra por owner_id', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    vi.mocked(getMyCompany).mockResolvedValue({ user: { id: 'user-1' }, company: null } as never);
    const supabase = mockSupabase({ results: [{ data: [] }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    await GET();
    expect(supabase.from.mock.results[0].value.eq).toHaveBeenCalledWith('owner_id', 'user-1');
  });

  it('sin temas: [] en vez de null', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [{ data: null }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await GET();
    expect(await res.json()).toEqual({ themes: [] });
  });

  it('error de la base: 500', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [{ data: null, error: { message: 'db down' } }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('No se pudo completar la operación. Probá de nuevo en un rato.'); // no filtra el mensaje de la base
  });
});

describe('POST /api/admin/saved-themes', () => {
  beforeEach(() => {
    vi.mocked(requireAdminUser).mockReset();
    vi.mocked(createClient).mockReset();
    vi.mocked(getMyCompany).mockReset();
    vi.mocked(getMyCompany).mockResolvedValue({ user: { id: 'user-1' }, company: { id: 'c1' } } as never);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue(null as never);
    const res = await POST(jsonRequest('http://localhost/api/admin/saved-themes', { name: 'Oscuro', config: { preset: 'dark' } }));
    expect(res.status).toBe(401);
  });

  it('falta el nombre: 400 antes de tocar la base', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/saved-themes', { name: '', config: { preset: 'dark' } }));
    expect(res.status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('falta la config: 400', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const res = await POST(jsonRequest('http://localhost/api/admin/saved-themes', { name: 'Oscuro' }));
    expect(res.status).toBe(400);
  });

  it('config no es un objeto: 400', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const res = await POST(jsonRequest('http://localhost/api/admin/saved-themes', { name: 'Oscuro', config: 'dark' }));
    expect(res.status).toBe(400);
  });

  it('error de la base al insertar: 500', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [{ data: null, error: { message: 'insert failed' } }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/saved-themes', { name: 'Oscuro', config: { preset: 'dark' } }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('No se pudo completar la operación. Probá de nuevo en un rato.'); // no filtra el mensaje de la base
  });

  it('alta con empresa: guarda company_id y owner_id', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [{ data: { id: 'theme-1' } }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    await POST(jsonRequest('http://localhost/api/admin/saved-themes', { name: 'Oscuro', config: { preset: 'dark' } }));
    const insert = supabase.from.mock.results[0].value.insert;
    expect(insert.mock.calls[0][0]).toMatchObject({ owner_id: 'user-1', company_id: 'c1' });
  });

  it('alta válida: inserta y devuelve el tema creado', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [{ data: { id: 'theme-1', name: 'Oscuro', config: { preset: 'dark' } } }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/saved-themes', { name: 'Oscuro', config: { preset: 'dark' } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ theme: { id: 'theme-1', name: 'Oscuro', config: { preset: 'dark' } } });
  });
});

describe('POST /api/admin/saved-themes: validación del tema', () => {
  beforeEach(() => {
    vi.mocked(requireAdminUser).mockReset();
    vi.mocked(createClient).mockReset();
    vi.mocked(getMyCompany).mockReset();
    vi.mocked(getMyCompany).mockResolvedValue({ user: { id: 'user-1' }, company: { id: 'c1' } } as never);
  });

  it.each([
    ['color que no es hex', { customColors: { bg: 'red' } }],
    ['fondo con una comilla', { backgroundImageUrl: "https://a.com/x'.jpg" }],
    ['radio inválido', { radius: '10vw' }],
  ])('400 con %s, sin tocar la base', async (_n, config) => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const supabase = mockSupabase({ results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(jsonRequest('http://localhost/api/admin/saved-themes', { name: 'Oscuro', config }));
    expect(res.status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('un body que no es JSON: 400 (antes era un 500)', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue({ id: 'user-1' } as never);
    const res = await POST(new Request('http://localhost/api/admin/saved-themes', { method: 'POST', body: '{roto' }));
    expect(res.status).toBe(400);
  });
});

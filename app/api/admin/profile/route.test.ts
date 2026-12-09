import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, jsonRequest } from '@/lib/test-helpers/supabase-mock';
import { GET, PATCH } from './route';

describe('GET /api/admin/profile', () => {
  beforeEach(() => {
    vi.mocked(createClient).mockReset();
  });

  it('sin sesión: 401', async () => {
    const supabase = mockSupabase({ user: null, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('con sesión pero sin perfil creado todavía: { profile: null }', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [{ data: null }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profile: null });
  });

  it('con perfil existente: lo devuelve', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [{ data: { id: 'user-1', handle: 'ana' } }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profile: { id: 'user-1', handle: 'ana' } });
  });

  it('error de la base: 500', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [{ error: { message: 'db down' } }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('No se pudo completar la operación. Probá de nuevo en un rato.'); // no filtra el mensaje de la base
  });
});

describe('PATCH /api/admin/profile', () => {
  beforeEach(() => {
    vi.mocked(createClient).mockReset();
    vi.mocked(createAdminClient).mockReset();
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ data: { company_id: 'c1' } }] }) as never);
  });

  it('sin sesión: 401', async () => {
    const supabase = mockSupabase({ user: null, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { displayName: 'Ana' }));
    expect(res.status).toBe(401);
  });

  it('email de contacto mal formado: 400 antes de tocar la base', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { contactEmail: 'no-es-email' }));
    expect(res.status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('perfil nuevo: genera un handle único a partir del nombre y lo crea', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: null }, // .from('profiles').select('handle')...maybeSingle() -> no existe fila
        { data: [] }, // ensureUniqueSlug: .from('profiles').select('handle').like(...) -> sin colisiones
        { data: { id: 'user-1', handle: 'ana-perez', display_name: 'Ana Pérez' }, error: null }, // upsert
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { displayName: 'Ana Pérez' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profile: { id: 'user-1', handle: 'ana-perez', display_name: 'Ana Pérez' } });
    expect(supabase.from).toHaveBeenCalledTimes(3);
  });

  it('perfil existente: conserva el handle ya asignado, no genera uno nuevo', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: { handle: 'ana-perez' } }, // ya tiene handle
        { data: { id: 'user-1', handle: 'ana-perez' }, error: null }, // upsert directo
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { bio: 'Arquitecta' }));
    expect(res.status).toBe(200);
    expect(supabase.from).toHaveBeenCalledTimes(2);
  });

  it('handle duplicado (23505): 409', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: { handle: 'ana-perez' } },
        { error: { code: '23505', message: 'duplicate key' } },
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { bio: 'x' }));
    expect(res.status).toBe(409);
  });

  it('error genérico de la base al guardar: 500', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: { handle: 'ana-perez' } },
        { error: { message: 'db down' } },
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { bio: 'x' }));
    expect(res.status).toBe(500);
  });

  const OLD_ID = '11111111-1111-4111-8111-111111111111';
  const upsertPayload = (supabase: ReturnType<typeof mockSupabase>, call: number) =>
    supabase.from.mock.results[call].value.upsert.mock.calls[0][0];

  it('featuredProjectId que ya no es tuyo (con empresa, otro dueño): 200 y guarda featured_project_id null', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [{ data: { handle: 'ana-perez' } }, { data: null }, { data: { id: 'user-1' }, error: null }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { bio: 'x', featuredProjectId: OLD_ID }));
    expect(res.status).toBe(200);
    expect(upsertPayload(supabase, 2)).toMatchObject({ bio: 'x', featured_project_id: null });
  });

  it('sin empresa con un id viejo: 200, guarda featured_project_id null junto con el resto, sin consultar projects', async () => {
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ data: null }] }) as never);
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [{ data: { handle: 'ana-perez' } }, { data: { id: 'user-1' }, error: null }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { bio: 'x', displayName: 'Ana', featuredProjectId: OLD_ID }));
    expect(res.status).toBe(200);
    expect(supabase.from).toHaveBeenCalledTimes(2);
    expect(upsertPayload(supabase, 1)).toMatchObject({ display_name: 'Ana', bio: 'x', featured_project_id: null });
  });

  it('sin empresa con featuredProjectId null: 200', async () => {
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ data: null }] }) as never);
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [{ data: { handle: 'ana-perez' } }, { data: { id: 'user-1' }, error: null }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { bio: 'x', featuredProjectId: null }));
    expect(res.status).toBe(200);
    expect(upsertPayload(supabase, 1)).toMatchObject({ featured_project_id: null });
  });

  it('sin featuredProjectId en el body: 200 y no toca el destacado', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [{ data: { handle: 'ana-perez' } }, { data: { id: 'user-1' }, error: null }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { bio: 'x' }));
    expect(res.status).toBe(200);
    expect(upsertPayload(supabase, 1)).not.toHaveProperty('featured_project_id');
  });

  it('featuredProjectId propio: lo guarda', async () => {
    const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: { handle: 'ana-perez' } },
        { data: { id: PROJECT_ID } }, // es dueña
        { data: { id: 'user-1', handle: 'ana-perez', featured_project_id: PROJECT_ID }, error: null },
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { bio: 'x', featuredProjectId: PROJECT_ID }));
    expect(res.status).toBe(200);
    expect(upsertPayload(supabase, 2)).toMatchObject({ featured_project_id: PROJECT_ID });
  });

  it('nuevos campos del editor (headline, disponibilidad, especialidades, aptitudes con nivel, premios, visibilidad): no rompen la validación ni el guardado', async () => {
    const supabase = mockSupabase({
      user: { id: 'user-1' },
      results: [
        { data: { handle: 'ana-perez' } },
        { data: { id: 'user-1', handle: 'ana-perez' }, error: null },
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', {
      bio: 'x',
      headline: 'Arquitecto · Vivienda',
      license: 'CAC 12.345',
      availability: 'hiring',
      specialties: ['Vivienda unifamiliar'],
      languages: ['Español', 'Inglés'],
      skills: [{ label: 'Revit', level: 3 }],
      awards: [{ name: 'Mención', year: '2026' }],
      isPublic: false,
      showContact: false,
      isIndexed: false,
    }));
    expect(res.status).toBe(200);
  });

  it('availability inválida: 400', async () => {
    const supabase = mockSupabase({ user: { id: 'user-1' }, results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await PATCH(jsonRequest('http://localhost/api/admin/profile', { availability: 'de-vacaciones' }));
    expect(res.status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });
});

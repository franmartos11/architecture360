import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({
  requireProjectAccess: vi.fn(),
  resolveProjectIdFromLead: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requireProjectAccess, resolveProjectIdFromLead } from '@/lib/supabase/require-project-access';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET, POST } from './route';

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const get = () => GET(jsonRequest('http://localhost/api/admin/leads/lead-1/eventos'), params('lead-1'));
const post = (body: unknown) => POST(jsonRequest('http://localhost/api/admin/leads/lead-1/eventos', body), params('lead-1'));

function setup(session: MockResult[], adminResults: MockResult[] = []) {
  const s = mockSupabase({ results: session });
  const a = mockSupabase({ results: adminResults });
  vi.mocked(requireProjectAccess).mockResolvedValue({ supabase: s, user: { id: 'user-1' }, role: 'gestor' } as never);
  vi.mocked(createAdminClient).mockReturnValue(a as never);
  return { s, a };
}

beforeEach(() => {
  vi.mocked(requireProjectAccess).mockReset();
  vi.mocked(resolveProjectIdFromLead).mockReset().mockResolvedValue('project-1');
  vi.mocked(createAdminClient).mockReset();
});

describe.each([['GET', get], ['POST', () => post({ body: 'hola' })]] as const)('%s /api/admin/leads/[id]/eventos: acceso', (_n, call) => {
  it('lead inexistente: 404', async () => {
    vi.mocked(resolveProjectIdFromLead).mockResolvedValue(null);
    expect((await call()).status).toBe(404);
  });
  it('sin sesión: 401', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });
  it('pide gestor; sin ese rol: 401 sin tocar la base (un editor ni ve el lead: RLS da 404 antes)', async () => {
    const { s, a } = setup([]);
    vi.mocked(requireProjectAccess).mockReset().mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(vi.mocked(requireProjectAccess).mock.calls[0][1]).toMatchObject({ minRole: 'gestor' });
    expect(s.from).not.toHaveBeenCalled();
    expect(a.from).not.toHaveBeenCalled();
  });
});

describe('GET /api/admin/leads/[id]/eventos', () => {
  it('eventos del más nuevo al más viejo y la llegada sintetizada al final', async () => {
    const { s } = setup([
      { data: { created_at: '2026-12-01T10:00:00Z', source: 'whatsapp_bot' } },
      { data: [
        { id: 'e2', kind: 'etapa', body: 'Etapa: Nuevo → Contactado', created_at: '2026-12-03T10:00:00Z', user_id: 'u1' },
        { id: 'e1', kind: 'nota', body: 'Llamó', created_at: '2026-12-02T10:00:00Z', user_id: 'u1' },
      ] },
    ]);
    const res = await get();
    expect(res.status).toBe(200);
    const { events } = await res.json();
    expect(events.map((e: { id: string }) => e.id)).toEqual(['e2', 'e1', 'arrival']);
    expect(events[2]).toMatchObject({ kind: 'llegada', synthetic: true, created_at: '2026-12-01T10:00:00Z', body: 'Llegó por WhatsApp' });
    expect(events[0].synthetic).toBe(false);
    const q = s.from.mock.results[1].value;
    expect(s.from).toHaveBeenCalledWith('lead_events');
    expect(q.eq).toHaveBeenCalledWith('lead_id', 'lead-1');
    expect(q.order).toHaveBeenCalledWith('created_at', { ascending: false });
  });

  it('error de la base: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: { created_at: 'x', source: null } }, { error: { message: 'boom' } }]);
    expect((await get()).status).toBe(500);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('POST /api/admin/leads/[id]/eventos', () => {
  it('nota válida: se recorta, se escribe con service role y devuelve 201', async () => {
    const row = { id: 'e1', kind: 'nota', body: 'Llamó', created_at: '2026-12-10T10:00:00Z', user_id: 'user-1' };
    const { s, a } = setup([], [{ data: row }]);
    const res = await post({ body: '  Llamó  ' });
    expect(res.status).toBe(201);
    expect((await res.json()).event).toMatchObject({ id: 'e1', kind: 'nota', synthetic: false });
    expect(a.from).toHaveBeenCalledWith('lead_events');
    expect(a.from.mock.results[0].value.insert.mock.calls[0][0]).toEqual({ lead_id: 'lead-1', project_id: 'project-1', user_id: 'user-1', kind: 'nota', body: 'Llamó' });
    expect(s.from).not.toHaveBeenCalled();
  });

  it('sanea la nota (markup y control)', async () => {
    const { a } = setup([], [{ data: { id: 'e1', kind: 'nota', body: 'x', created_at: 't', user_id: 'user-1' } }]);
    expect((await post({ body: '<b>Llamó</b>\x00 <script>x()</script>' })).status).toBe(201);
    expect(a.from.mock.results[0].value.insert.mock.calls[0][0].body).toBe('Llamó');
  });

  it('nota vacía, de más de 2000 o sin body: 400', async () => {
    const { a } = setup([], []);
    for (const b of [{ body: '   ' }, { body: 'a'.repeat(2001) }, {}, { body: 5 }]) expect((await post(b)).status).toBe(400);
    expect(a.from).not.toHaveBeenCalled();
  });

  it('body que no es un objeto: 400', async () => {
    setup([], []);
    expect((await post([1])).status).toBe(400);
  });

  it('error de la base: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([], [{ error: { message: 'boom' } }]);
    expect((await post({ body: 'hola' })).status).toBe(500);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

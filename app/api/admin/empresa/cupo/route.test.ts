import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ getWorkingCompany: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/site-url', () => ({ siteUrl: () => 'https://atrium.test' }));
vi.mock('@/lib/platform-admin', () => ({ PLATFORM_ADMIN_EMAILS: ['uno@x.com', 'dos@x.com'] }));
const pendientes: Promise<unknown>[] = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => { pendientes.push(Promise.resolve().then(fn)); },
}));

import { getWorkingCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendEmail } from '@/lib/email';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET, POST } from './route';

const URL = 'http://localhost/api/admin/empresa/cupo';
const post = (body: unknown) => POST(jsonRequest(URL, body));

type Working = Awaited<ReturnType<typeof getWorkingCompany>>;
const working = (over: { role?: string; status?: string; support?: unknown } = {}) =>
  ({
    user: { id: 'u1', email: 'ana@acme.com' },
    company: { id: 'c1', name: 'Acme <SA>', status: over.status ?? 'approved', maxProjects: 3, role: over.role ?? 'administrador' },
    support: over.support ?? null,
  }) as unknown as Working;

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

beforeEach(() => {
  pendientes.length = 0;
  vi.mocked(sendEmail).mockClear();
  vi.mocked(getWorkingCompany).mockReset().mockResolvedValue(working());
});

describe('POST /api/admin/empresa/cupo: permisos', () => {
  it('sin sesión: 401', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(null);
    expect((await post({ requestedMax: 5 })).status).toBe(401);
  });

  it('gestor: 403', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ role: 'gestor' }));
    const supabase = setup([]);
    expect((await post({ requestedMax: 5 })).status).toBe(403);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('en modo soporte: 403 con "modo soporte"', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ support: { id: 's1' } }));
    const supabase = setup([]);
    const res = await post({ requestedMax: 5 });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain('modo soporte');
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('empresa no aprobada: 403', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ status: 'pending' }));
    expect((await post({ requestedMax: 5 })).status).toBe(403);
  });
});

describe('POST /api/admin/empresa/cupo: validación y alta', () => {
  it('requestedMax inválido, menor que 1 o ≤ cupo actual: 400', async () => {
    const supabase = setup([]);
    for (const requestedMax of ['5', 4.5, 0, -2, 3, 2, undefined]) {
      expect((await post({ requestedMax })).status).toBe(400);
    }
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('pedido pendiente existente: 409', async () => {
    setup([{ error: { code: '23505', message: 'dup' } }]);
    const res = await post({ requestedMax: 5 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Ya pediste más proyectos; te avisamos cuando lo veamos.');
    expect(pendientes).toHaveLength(0);
  });

  it('otro error de la base: 500 sin mail', async () => {
    setup([{ error: { message: 'boom' } }]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await post({ requestedMax: 5 })).status).toBe(500);
    expect(pendientes).toHaveLength(0);
  });

  it('feliz: inserta, 201 y avisa a cada admin global', async () => {
    const supabase = setup([{ data: { id: 'r1' } }]);
    const res = await post({ requestedMax: 5, note: '  Necesito <b>más</b>  ' });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 'r1' });

    expect(supabase.from).toHaveBeenCalledWith('company_quota_requests');
    expect(supabase.from.mock.results[0].value.insert).toHaveBeenCalledWith({
      company_id: 'c1',
      requested_by: 'u1',
      requested_max: 5,
      tipo: 'cupo',
      note: expect.any(String),
    });

    await Promise.all(pendientes);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(vi.mocked(sendEmail).mock.calls.map((c) => c[0].to).sort()).toEqual(['dos@x.com', 'uno@x.com']);
    const { html, subject } = vi.mocked(sendEmail).mock.calls[0][0];
    expect(subject).toContain('Acme <SA>');
    expect(html).toContain('Acme &lt;SA&gt;');
    expect(html).not.toContain('<SA>');
    expect(html).toContain('5');
    expect(html).toContain('https://atrium.test/admin/plataforma');
  });

  it('la nota se corta a 1000 caracteres', async () => {
    const supabase = setup([{ data: { id: 'r1' } }]);
    await post({ requestedMax: 5, note: 'a'.repeat(1500) });
    const inserted = supabase.from.mock.results[0].value.insert.mock.calls[0][0];
    expect(inserted.note).toHaveLength(1000);
  });

  it('sin nota inserta null', async () => {
    const supabase = setup([{ data: { id: 'r1' } }]);
    await post({ requestedMax: 5 });
    expect(supabase.from.mock.results[0].value.insert.mock.calls[0][0].note).toBeNull();
  });
});

describe('POST /api/admin/empresa/cupo: pasar a cliente', () => {
  it('en prueba (vigente o vencida) con tipo pasar_a_cliente: 201, cupo 1 y mail que lo dice', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ status: 'trial' }));
    const supabase = setup([{ data: { id: 'r2' } }]);
    const res = await post({ tipo: 'pasar_a_cliente', note: 'Quiero seguir' });
    expect(res.status).toBe(201);
    expect(supabase.from.mock.results[0].value.insert).toHaveBeenCalledWith({
      company_id: 'c1',
      requested_by: 'u1',
      requested_max: 1,
      tipo: 'pasar_a_cliente',
      note: 'Quiero seguir',
    });
    await Promise.all(pendientes);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const { html, subject } = vi.mocked(sendEmail).mock.calls[0][0];
    expect(subject).toBe('Acme <SA> quiere pasar a cliente');
    expect(html).toContain('pasar a cliente');
  });

  it('en prueba sin tipo (o con tipo cupo): 403 sin tocar la base', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ status: 'trial' }));
    const supabase = setup([]);
    expect((await post({ requestedMax: 5 })).status).toBe(403);
    expect((await post({ tipo: 'cupo', requestedMax: 5 })).status).toBe(403);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('ya cliente con tipo pasar_a_cliente: 409', async () => {
    const supabase = setup([]);
    const res = await post({ tipo: 'pasar_a_cliente' });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Tu empresa ya es cliente.');
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('un segundo "Quiero seguir": 409 con el texto de seguir', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ status: 'trial' }));
    setup([{ error: { code: '23505', message: 'dup' } }]);
    const res = await post({ tipo: 'pasar_a_cliente' });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Ya pediste seguir. Te escribimos en breve.');
    expect(pendientes).toHaveLength(0);
  });

  it('tipo inválido: 400; empresa pendiente con pasar_a_cliente: 403', async () => {
    setup([]);
    expect((await post({ tipo: 'regalo' })).status).toBe(400);
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ status: 'pending' }));
    expect((await post({ tipo: 'pasar_a_cliente' })).status).toBe(403);
  });
});

describe('GET /api/admin/empresa/cupo', () => {
  it('sin sesión: 401; gestor: 403', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ role: 'gestor' }));
    expect((await GET()).status).toBe(403);
  });

  it('en modo soporte: request null sin consultar', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(working({ support: { id: 's1' } }));
    const supabase = setup([]);
    const res = await GET();
    expect(await res.json()).toEqual({ request: null });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('devuelve el pendiente de su empresa', async () => {
    const supabase = setup([{ data: { id: 'r1', requested_max: 6, note: 'hola', created_at: '2026-12-10T10:00:00Z' } }]);
    const res = await GET();
    expect(await res.json()).toEqual({ request: { id: 'r1', requestedMax: 6, note: 'hola', createdAt: '2026-12-10T10:00:00Z' } });
    const q = supabase.from.mock.results[0].value;
    expect(q.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(q.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('sin pendiente: request null', async () => {
    setup([{ data: null }]);
    expect(await (await GET()).json()).toEqual({ request: null });
  });
});

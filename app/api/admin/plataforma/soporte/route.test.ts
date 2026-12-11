import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn(), getSupportSession: vi.fn(), SUPPORT_HOURS: 2 }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/supabase/require-project-access', () => ({ ACTIVE_PROJECT_COOKIE: 'active_project_id' }));
vi.mock('next/headers', () => ({ cookies: vi.fn() }));

import { cookies } from 'next/headers';
import { requirePlatformAdmin, getSupportSession } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, jsonRequest } from '@/lib/test-helpers/supabase-mock';
import { GET, POST, DELETE } from './route';

const COMPANY = '5b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const URL = 'http://localhost/api/admin/plataforma/soporte';
const cookieDelete = vi.fn();

beforeEach(() => {
  vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'fran', email: 'franmartos11@gmail.com' } as never);
  vi.mocked(getSupportSession).mockReset().mockResolvedValue(null);
  cookieDelete.mockReset();
  vi.mocked(cookies).mockResolvedValue({ delete: cookieDelete } as never);
});

describe('/api/admin/plataforma/soporte sin admin global', () => {
  it('404 en los tres métodos, sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const admin = mockSupabase();
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect((await GET()).status).toBe(404);
    expect((await POST(jsonRequest(URL, { companyId: COMPANY }))).status).toBe(404);
    expect((await DELETE()).status).toBe(404);
    expect(admin.from).not.toHaveBeenCalled();
    expect(cookieDelete).not.toHaveBeenCalled();
  });
});

describe('POST: entrar como soporte', () => {
  it('companyId inválido: 400', async () => {
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase() as never);
    expect((await POST(jsonRequest(URL, { companyId: 'x' }))).status).toBe(400);
  });

  it('empresa inexistente: 404 sin abrir sesión', async () => {
    const admin = mockSupabase({ results: [{ data: null }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect((await POST(jsonRequest(URL, { companyId: COMPANY }))).status).toBe(404);
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('cierra la sesión anterior, abre una de 2 horas y borra el proyecto activo', async () => {
    const admin = mockSupabase({ results: [{ data: { id: COMPANY, name: 'Otra' } }, { data: null }, { data: null }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    const before = Date.now();

    const res = await POST(jsonRequest(URL, { companyId: COMPANY }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.companyName).toBe('Otra');

    const close = admin.from.mock.results[1].value;
    expect(close.update).toHaveBeenCalledWith({ ended_at: expect.any(String) });
    expect(close.eq).toHaveBeenCalledWith('user_id', 'fran');
    expect(close.is).toHaveBeenCalledWith('ended_at', null);

    const inserted = admin.from.mock.results[2].value.insert.mock.calls[0][0];
    expect(inserted).toMatchObject({ user_id: 'fran', company_id: COMPANY });
    const hours = (Date.parse(inserted.expires_at) - before) / 3_600_000;
    expect(hours).toBeGreaterThanOrEqual(2 - 0.01);
    expect(hours).toBeLessThanOrEqual(2 + 0.01);
    expect(body.expiresAt).toBe(inserted.expires_at);
    expect(cookieDelete).toHaveBeenCalledWith('active_project_id');
  });

  it('guarda el motivo recortado y sin espacios de más; sin motivo queda null', async () => {
    const run = async (body: Record<string, unknown>) => {
      const admin = mockSupabase({ results: [{ data: { id: COMPANY, name: 'Otra' } }, { data: null }, { data: null }] });
      vi.mocked(createAdminClient).mockReturnValue(admin as never);
      const res = await POST(jsonRequest(URL, { companyId: COMPANY, ...body }));
      expect(res.status).toBe(201);
      return admin.from.mock.results[2].value.insert.mock.calls[0][0];
    };
    expect(await run({})).not.toHaveProperty('reason');
    expect(await run({ reason: '   ' })).not.toHaveProperty('reason');
    expect((await run({ reason: '  ayuda\n\t con   el   alta ' })).reason).toBe('ayuda con el alta');
  });

  it('un motivo de 300 caracteres se guarda en 200', async () => {
    const admin = mockSupabase({ results: [{ data: { id: COMPANY, name: 'Otra' } }, { data: null }, { data: null }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect((await POST(jsonRequest(URL, { companyId: COMPANY, reason: 'x'.repeat(300) }))).status).toBe(201);
    const inserted = admin.from.mock.results[2].value.insert.mock.calls[0][0];
    expect(inserted.reason).toHaveLength(200);
  });

  it('sin la columna reason en la base: reintenta sin motivo y entra igual', async () => {
    const admin = mockSupabase({ results: [{ data: { id: COMPANY, name: 'Otra' } }, { data: null }, { error: { code: '42703', message: 'column "reason" of relation "platform_support_sessions" does not exist' } }, { data: null }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect((await POST(jsonRequest(URL, { companyId: COMPANY, reason: 'ayuda' }))).status).toBe(201);
    expect(admin.from.mock.results[2].value.insert.mock.calls[0][0]).toHaveProperty('reason', 'ayuda');
    expect(admin.from.mock.results[3].value.insert.mock.calls[0][0]).not.toHaveProperty('reason');
    expect(cookieDelete).toHaveBeenCalledWith('active_project_id');
  });

  it('si falla abrir la sesión: 500 y no borra la cookie', async () => {
    const admin = mockSupabase({ results: [{ data: { id: COMPANY, name: 'Otra' } }, { data: null }, { error: { message: 'boom' } }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await POST(jsonRequest(URL, { companyId: COMPANY }))).status).toBe(500);
    expect(cookieDelete).not.toHaveBeenCalled();
  });
});

describe('DELETE: salir del soporte', () => {
  it('cierra las sesiones abiertas y borra el proyecto activo', async () => {
    const admin = mockSupabase({ results: [{ data: null }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect((await DELETE()).status).toBe(200);
    const close = admin.from.mock.results[0].value;
    expect(close.update).toHaveBeenCalledWith({ ended_at: expect.any(String) });
    expect(close.eq).toHaveBeenCalledWith('user_id', 'fran');
    expect(cookieDelete).toHaveBeenCalledWith('active_project_id');
  });
});

describe('GET: registro y sesión activa', () => {
  it('sin la columna reason en la base: reintenta sin ella y devuelve reason null', async () => {
    vi.mocked(getSupportSession).mockResolvedValue(null);
    const admin = mockSupabase({
      results: [
        { error: { code: '42703', message: 'column platform_support_sessions.reason does not exist' } },
        { data: [{ id: 's1', company_id: COMPANY, started_at: '2026-12-09T03:00:00Z', expires_at: '2026-12-09T05:00:00Z', ended_at: null, company: { name: 'Otra' } }] },
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).log[0]).toMatchObject({ id: 's1', reason: null });
    expect(admin.from).toHaveBeenCalledTimes(2);
  });

  it('devuelve el registro con el nombre de la empresa y la sesión activa', async () => {
    const active = { id: 's2', companyId: COMPANY, companyName: 'Otra', companyStatus: 'approved', maxProjects: 3, expiresAt: '2026-12-10T05:00:00Z' };
    vi.mocked(getSupportSession).mockResolvedValue(active as never);
    const admin = mockSupabase({
      results: [{
        data: [
          { id: 's2', company_id: COMPANY, started_at: '2026-12-10T03:00:00Z', expires_at: '2026-12-10T05:00:00Z', ended_at: null, reason: 'ayuda con el alta', company: { name: 'Otra' } },
          { id: 's1', company_id: COMPANY, started_at: '2026-12-09T03:00:00Z', expires_at: '2026-12-09T05:00:00Z', ended_at: '2026-12-09T03:30:00Z', reason: null, company: [{ name: 'Otra' }] },
        ],
      }],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.active).toEqual(active);
    expect(body.log).toEqual([
      { id: 's2', companyId: COMPANY, companyName: 'Otra', startedAt: '2026-12-10T03:00:00Z', expiresAt: '2026-12-10T05:00:00Z', endedAt: null, reason: 'ayuda con el alta' },
      { id: 's1', companyId: COMPANY, companyName: 'Otra', startedAt: '2026-12-09T03:00:00Z', expiresAt: '2026-12-09T05:00:00Z', endedAt: '2026-12-09T03:30:00Z', reason: null },
    ]);
  });
});

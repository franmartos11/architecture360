import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/auth', () => ({ getRequestUser: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitOrRespond: vi.fn().mockResolvedValue(null) }));

import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { PATCH, POST } from './route';

const req = (body: unknown) => jsonRequest('http://localhost/api/admin/acceso/prueba', body);
const body = { companyName: 'Constructora Sur', contactName: 'Juan' };

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

// Orden: company_members, company_invitations, wa_bots, trial_codes delete, trial_codes insert
const ok: MockResult[] = [
  { data: null },
  { data: [] },
  { data: { numero: '549111' } },
  { error: null },
  { error: null },
];

describe('POST /api/admin/acceso/prueba', () => {
  beforeEach(() => {
    vi.mocked(rateLimitOrRespond).mockClear();
    vi.mocked(getRequestUser)
      .mockReset()
      .mockResolvedValue({ id: 'u1', email: 'Juan@Gmail.com', email_confirmed_at: '2026-12-01T00:00:00Z' } as never);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(getRequestUser).mockResolvedValue(null);
    expect((await POST(req(body))).status).toBe(401);
  });

  it('companyName vacío: 400', async () => {
    setup([]);
    expect((await POST(req({ ...body, companyName: '  ' }))).status).toBe(400);
  });

  it('rate limit: 5 por hora por usuario', async () => {
    setup(ok);
    await POST(req(body));
    expect(rateLimitOrRespond).toHaveBeenCalledWith({ key: 'acceso-prueba:user:u1', windowSeconds: 3600, max: 5 });
  });

  it('ya tiene empresa: 409', async () => {
    setup([{ data: { user_id: 'u1' } }]);
    expect((await POST(req(body))).status).toBe(409);
  });

  it('invitación pendiente: 409', async () => {
    const s = setup([{ data: null }, { data: [{ id: 'i1' }] }]);
    expect((await POST(req(body))).status).toBe(409);
    const inv = s.from.mock.results[1].value;
    expect(inv.eq).toHaveBeenCalledWith('email', 'juan@gmail.com');
    expect(inv.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('sin bot verificador: 503', async () => {
    setup([{ data: null }, { data: [] }, { data: null }]);
    const res = await POST(req(body));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('La verificación por WhatsApp no está disponible.');
  });

  it('201 con código de 6 dígitos y waLink; borra los códigos sin usar del usuario', async () => {
    const s = setup(ok);
    const res = await POST(req(body));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.code).toMatch(/^\d{6}$/);
    expect(json.waLink).toContain('Mi%20c%C3%B3digo%20de%20Atrium%20es%20' + json.code);
    expect(new Date(json.expiresAt).getTime()).toBeGreaterThan(Date.now());
    const del = s.from.mock.results[3].value;
    expect(del.delete).toHaveBeenCalled();
    expect(del.eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(del.is).toHaveBeenCalledWith('used_at', null);
    const ins = s.from.mock.results[4].value.insert.mock.calls[0][0];
    expect(ins).toMatchObject({ user_id: 'u1', code: json.code, company_name: 'Constructora Sur', contact_name: 'Juan' });
  });

  it('si el código choca (23505) lo genera de nuevo', async () => {
    const s = setup([...ok.slice(0, 4), { error: { code: '23505' } }, { error: null }]);
    const res = await POST(req(body));
    expect(res.status).toBe(201);
    expect(s.from).toHaveBeenCalledTimes(6);
  });

  it('error al insertar: 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([...ok.slice(0, 4), { error: { code: 'XX', message: 'boom' } }]);
    expect((await POST(req(body))).status).toBe(500);
  });
});

describe('PATCH /api/admin/acceso/prueba (cambiar el nombre)', () => {
  const patch = (b: unknown) => jsonRequest('http://localhost/api/admin/acceso/prueba', b, { method: 'PATCH' });

  beforeEach(() => {
    vi.mocked(getRequestUser)
      .mockReset()
      .mockResolvedValue({ id: 'u1', email: 'Juan@Gmail.com', email_confirmed_at: '2026-12-01T00:00:00Z' } as never);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(getRequestUser).mockResolvedValue(null);
    expect((await PATCH(patch(body))).status).toBe(401);
  });

  it('nombres inválidos: 400 sin tocar la base', async () => {
    const s = setup([]);
    expect((await PATCH(patch({ ...body, contactName: '   ' }))).status).toBe(400);
    expect((await PATCH(patch({ companyName: 'X' }))).status).toBe(400);
    expect(s.from).not.toHaveBeenCalled();
  });

  it('actualiza solo el código vigente propio, con los nombres saneados, y no crea uno nuevo', async () => {
    const s = setup([{ data: null }, { data: [] }, { data: [{ id: 'tc1' }] }]);
    const antes = Date.now();
    const res = await PATCH(patch({ companyName: '  Constructora <b>Norte</b> ', contactName: ' Ana ' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(s.from).toHaveBeenCalledTimes(3);
    expect(s.from).toHaveBeenNthCalledWith(3, 'trial_codes');
    const upd = s.from.mock.results[2].value;
    expect(upd.update).toHaveBeenCalledWith({ company_name: expect.not.stringContaining('<'), contact_name: 'Ana' });
    expect(upd.update.mock.calls[0][0].company_name).toContain('Constructora');
    expect(upd.eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(upd.is).toHaveBeenCalledWith('used_at', null);
    const [col, desde] = upd.gt.mock.calls[0] as [string, string];
    expect(col).toBe('expires_at');
    expect(Math.abs(new Date(desde).getTime() - antes)).toBeLessThan(5_000);
    expect(upd.insert).not.toHaveBeenCalled();
    expect(upd.delete).not.toHaveBeenCalled();
  });

  it('sin código vigente: 404 con "El código venció. Pedí otro."', async () => {
    setup([{ data: null }, { data: [] }, { data: [] }]);
    const res = await PATCH(patch(body));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'El código venció. Pedí otro.' });
  });

  it('ya tiene empresa o invitación pendiente: 409 sin tocar el código', async () => {
    let s = setup([{ data: { user_id: 'u1' } }]);
    expect((await PATCH(patch(body))).status).toBe(409);
    expect(s.from).toHaveBeenCalledTimes(1);
    s = setup([{ data: null }, { data: [{ id: 'i1' }] }]);
    expect((await PATCH(patch(body))).status).toBe(409);
    expect(s.from).toHaveBeenCalledTimes(2);
  });

  it('error de la base: 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: null }, { data: [] }, { error: { message: 'boom' } }]);
    expect((await PATCH(patch(body))).status).toBe(500);
  });
});

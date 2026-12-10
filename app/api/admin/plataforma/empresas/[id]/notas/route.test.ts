import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { PUT } from './route';

const ID = '5b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const put = (body: unknown, id = ID) =>
  PUT(jsonRequest(`http://localhost/api/admin/plataforma/empresas/${id}/notas`, body, { method: 'PUT' }), { params: Promise.resolve({ id }) });
const BODY = { contactName: 'Ana', contactEmail: 'ana@acme.com', contactPhone: '+54 11 5555', notes: 'Llamar el lunes' };

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

beforeEach(() => {
  vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'fran' } as never);
});

describe('PUT /api/admin/plataforma/empresas/[id]/notas', () => {
  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = setup([]);
    expect((await put(BODY)).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('id inválido: 404 sin tocar la base', async () => {
    const supabase = setup([]);
    expect((await put(BODY, 'nope')).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('empresa inexistente: 404 y no escribe', async () => {
    const supabase = setup([{ data: null }]);
    expect((await put(BODY)).status).toBe(404);
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it('mail mal formado: 400', async () => {
    const supabase = setup([]);
    expect((await put({ ...BODY, contactEmail: 'no-es-mail' })).status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('largos: nombre, teléfono y notas se recortan; un mail demasiado largo da 400', async () => {
    const supabase = setup([{ data: { id: ID } }, { error: null }]);
    const res = await put({ ...BODY, contactName: 'a'.repeat(150), contactPhone: '1'.repeat(80), notes: 'n'.repeat(5000) });
    expect(res.status).toBe(200);
    const [row] = supabase.from.mock.results[1].value.upsert.mock.calls[0];
    expect(row.contact_name).toHaveLength(120);
    expect(row.contact_phone).toHaveLength(50);
    expect(row.notes).toHaveLength(4000);
    expect((await put({ ...BODY, contactEmail: `${'a'.repeat(200)}@acme.com` })).status).toBe(400);
  });

  it('las notas conservan los saltos de línea', async () => {
    const supabase = setup([{ data: { id: ID } }, { error: null }]);
    await put({ ...BODY, notes: 'uno\ndos' });
    expect(supabase.from.mock.results[1].value.upsert.mock.calls[0][0].notes).toBe('uno\ndos');
  });

  it('guarda con upsert, sanitizado, y devuelve las notas', async () => {
    const supabase = setup([{ data: { id: ID } }, { error: null }]);
    const res = await put({ ...BODY, contactName: ' <b>Ana</b> ' });
    expect(res.status).toBe(200);
    const upsert = supabase.from.mock.results[1].value.upsert;
    expect(supabase.from).toHaveBeenNthCalledWith(2, 'company_admin_notes');
    const [row, opts] = upsert.mock.calls[0];
    expect(row).toMatchObject({ company_id: ID, contact_name: 'Ana', contact_email: 'ana@acme.com', contact_phone: '+54 11 5555', notes: 'Llamar el lunes' });
    expect(typeof row.updated_at).toBe('string');
    expect(opts).toEqual({ onConflict: 'company_id' });
    const { adminNotes } = await res.json();
    expect(adminNotes).toEqual({
      contactName: 'Ana', contactEmail: 'ana@acme.com', contactPhone: '+54 11 5555', notes: 'Llamar el lunes', updatedAt: row.updated_at,
    });
  });

  it('vacíos se guardan como null', async () => {
    const supabase = setup([{ data: { id: ID } }, { error: null }]);
    const res = await put({ contactName: '', contactEmail: '', contactPhone: '  ', notes: '' });
    expect(res.status).toBe(200);
    const [row] = supabase.from.mock.results[1].value.upsert.mock.calls[0];
    expect(row).toMatchObject({ contact_name: null, contact_email: null, contact_phone: null, notes: null });
    expect((await res.json()).adminNotes).toMatchObject({ contactName: '', contactEmail: '', contactPhone: '', notes: '' });
  });

  it('error al guardar: 500', async () => {
    setup([{ data: { id: ID } }, { error: { message: 'boom' } }]);
    expect((await put(BODY)).status).toBe(500);
  });
});

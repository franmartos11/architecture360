import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
// after(): los emails salen después de responder. Acá se guardan y cada test
// los espera con `enviados()` antes de mirar sendEmail.
const pendientes: Promise<unknown>[] = [];
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (fn: () => unknown) => { pendientes.push(Promise.resolve().then(fn)); },
}));
const enviados = () => Promise.all(pendientes.splice(0));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitOrRespond: vi.fn().mockResolvedValue(null) }));

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendEmail } from '@/lib/email';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { mockSupabase, jsonRequest } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const VALID_BODY = { name: 'Ana Pérez', email: 'ana@example.com', phone: '+54 351 555 0000' };

function req(body: unknown, headers: Record<string, string> = {}) {
  return jsonRequest('http://localhost/api/leads', body, { headers });
}

describe('POST /api/leads', () => {
  beforeEach(async () => {
    await enviados(); // que nada de un test anterior corra con los mocks de este
    vi.mocked(rateLimitOrRespond).mockReset().mockResolvedValue(null);
    vi.mocked(sendEmail).mockReset().mockResolvedValue(undefined);
    vi.mocked(createClient).mockReset();
    vi.mocked(createAdminClient).mockReset();
  });

  it('body inválido: 400 antes de tocar la base', async () => {
    const supabase = mockSupabase({ results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);

    const res = await POST(req({ name: '', email: 'no-es-email', phone: '' }));
    expect(res.status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('lead válido, proyecto con dueño: inserta y notifica por email', async () => {
    const supabase = mockSupabase({
      results: [
        { data: { id: 'project-1', name: 'Torre del Mar', owner_id: 'owner-1' } }, // .from('projects')...maybeSingle()
      ],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    const admin = { ...mockSupabase({ results: [{ error: null }] }), auth: { admin: { getUserById: vi.fn().mockResolvedValue({ data: { user: { email: 'dueño@example.com' } } }) } } };
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await POST(req(VALID_BODY, { 'x-forwarded-for': '1.2.3.4' }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    await enviados();
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'dueño@example.com', subject: expect.stringContaining('Torre del Mar') }));
  });

  describe('avisos según la empresa', () => {
    const conEmail = (admin: object) => ({
      ...admin,
      auth: { admin: { getUserById: vi.fn(async (id: string) => ({ data: { user: { email: `${id}@example.com` } } })) } },
    });

    it('proyecto de empresa: avisa a administradores y gestores, no a editores', async () => {
      vi.mocked(createClient).mockResolvedValue(
        mockSupabase({ results: [{ data: { id: 'project-1', name: 'Torre', owner_id: 'owner-1', company_id: 'emp-1' } }] }) as never,
      );
      const admin = conEmail(mockSupabase({
        results: [
          { error: null }, // insert leads
          { data: [{ user_id: 'ed', role: 'editor' }, { user_id: 'ge', role: 'gestor' }, { user_id: 'ad', role: 'administrador' }] },
        ],
      }));
      vi.mocked(createAdminClient).mockReturnValue(admin as never);

      const res = await POST(req(VALID_BODY));
      expect(res.status).toBe(200);
      await enviados();
      expect(vi.mocked(sendEmail).mock.calls.map((c) => c[0].to)).toEqual(['ad@example.com', 'ge@example.com']);
    });

    it('proyecto de empresa: si falla la lectura del equipo, no manda mails y el lead se guarda', async () => {
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(createClient).mockResolvedValue(
        mockSupabase({ results: [{ data: { id: 'project-1', name: 'Torre', owner_id: 'owner-1', company_id: 'emp-1' } }] }) as never,
      );
      vi.mocked(createAdminClient).mockReturnValue(conEmail(mockSupabase({ results: [{ error: null }, { error: { message: 'caído' } }] })) as never);

      const res = await POST(req(VALID_BODY));
      expect(res.status).toBe(200);
      await enviados();
      expect(sendEmail).not.toHaveBeenCalled();
      expect(errorLog).toHaveBeenCalled();
      errorLog.mockRestore();
    });

    it('base sin el SQL de empresas (42703, columna inexistente): reintenta sin company_id y guarda con project_id', async () => {
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
      const supabase = mockSupabase({
        results: [
          { data: null, error: { code: '42703', message: 'column projects.company_id does not exist' } },
          { data: { id: 'project-1', name: 'Torre', owner_id: 'owner-1' } },
        ],
      });
      vi.mocked(createClient).mockResolvedValue(supabase as never);
      const admin = mockSupabase({ results: [{ error: null }, { data: [] }] });
      vi.mocked(createAdminClient).mockReturnValue(conEmail(admin) as never);

      const res = await POST(req(VALID_BODY));
      expect(res.status).toBe(200);
      expect(supabase.from.mock.results[0].value.select).toHaveBeenCalledWith('id, name, owner_id, company_id');
      expect(supabase.from.mock.results[1].value.select).toHaveBeenCalledWith('id, name, owner_id');
      expect(admin.from.mock.results[0].value.insert.mock.calls[0][0]).toMatchObject({ project_id: 'project-1' });
      await enviados();
      expect(vi.mocked(sendEmail).mock.calls.map((c) => c[0].to)).toEqual(['owner-1@example.com']);
      errorLog.mockRestore();
    });

    it('proyecto sin empresa: sigue avisando al dueño y a los miembros del proyecto', async () => {
      vi.mocked(createClient).mockResolvedValue(
        mockSupabase({ results: [{ data: { id: 'project-1', name: 'Torre', owner_id: 'owner-1', company_id: null } }] }) as never,
      );
      vi.mocked(createAdminClient).mockReturnValue(conEmail(mockSupabase({
        results: [{ error: null }, { data: [{ user_id: 'ge', role: 'gestor', status: 'accepted' }, { user_id: 'ed', role: 'editor', status: 'accepted' }] }],
      })) as never);

      await POST(req(VALID_BODY));
      await enviados();
      expect(vi.mocked(sendEmail).mock.calls.map((c) => c[0].to)).toEqual(['owner-1@example.com', 'ge@example.com']);
    });
  });

  describe('correo de avisos del proyecto', () => {
    const conEmail = (admin: object) => ({
      ...admin,
      auth: { admin: { getUserById: vi.fn(async (id: string) => ({ data: { user: { email: `${id}@example.com` } } })) } },
    });

    it('además del equipo, le llega al correo del proyecto, sin la línea del panel', async () => {
      vi.mocked(createClient).mockResolvedValue(
        mockSupabase({ results: [{ data: { id: 'project-1', name: 'Torre', owner_id: 'owner-1', company_id: 'emp-1' } }] }) as never,
      );
      vi.mocked(createAdminClient).mockReturnValue(conEmail(mockSupabase({
        results: [{ error: null }, { data: [{ user_id: 'ad', role: 'administrador' }] }, { data: { consultas_email: 'Santiago@Gmail.com' } }],
      })) as never);

      await POST(req(VALID_BODY));
      await enviados();
      const llamadas = vi.mocked(sendEmail).mock.calls.map((c) => c[0]);
      expect(llamadas.map((c) => c.to)).toEqual(['ad@example.com', 'santiago@gmail.com']);
      expect(llamadas[0].html).toContain('panel de administración');
      expect(llamadas[1].html).not.toContain('panel de administración');
      expect(llamadas[1].subject).toBe('Nuevo lead en Torre');
    });

    it('si falla la lectura del equipo, el correo del proyecto igual recibe el aviso', async () => {
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(createClient).mockResolvedValue(
        mockSupabase({ results: [{ data: { id: 'project-1', name: 'Torre', owner_id: 'owner-1', company_id: 'emp-1' } }] }) as never,
      );
      vi.mocked(createAdminClient).mockReturnValue(conEmail(mockSupabase({
        results: [{ error: null }, { error: { message: 'caído' } }, { data: { consultas_email: 'santiago@gmail.com' } }],
      })) as never);

      await POST(req(VALID_BODY));
      await enviados();
      expect(vi.mocked(sendEmail).mock.calls.map((c) => c[0].to)).toEqual(['santiago@gmail.com']);
      errorLog.mockRestore();
    });

    it('si el correo del proyecto ya es de alguien del equipo, no se manda dos veces', async () => {
      vi.mocked(createClient).mockResolvedValue(
        mockSupabase({ results: [{ data: { id: 'project-1', name: 'Torre', owner_id: 'owner-1', company_id: null } }] }) as never,
      );
      vi.mocked(createAdminClient).mockReturnValue(conEmail(mockSupabase({
        results: [{ error: null }, { data: [] }, { data: { consultas_email: 'OWNER-1@example.com' } }],
      })) as never);

      await POST(req(VALID_BODY));
      await enviados();
      expect(vi.mocked(sendEmail).mock.calls.map((c) => c[0].to)).toEqual(['owner-1@example.com']);
    });
  });

  it('si el rate limit falla (base caída), el lead se guarda igual', async () => {
    vi.mocked(rateLimitOrRespond).mockRejectedValue(new Error('rate limit: timeout'));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(createClient).mockResolvedValue(mockSupabase({ results: [{ data: null }] }) as never);
    const admin = mockSupabase({ results: [{ error: null }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await POST(req(VALID_BODY, { 'x-forwarded-for': '1.2.3.4' }));

    expect(res.status).toBe(200);
    expect(admin.from).toHaveBeenCalledWith('leads');
    expect(errorLog).toHaveBeenCalled();
    errorLog.mockRestore();
  });

  it('pasado el límite: 429 y no guarda', async () => {
    vi.mocked(rateLimitOrRespond).mockResolvedValue(new Response(null, { status: 429 }) as never);
    const admin = mockSupabase({ results: [] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    vi.mocked(createClient).mockResolvedValue(mockSupabase({ results: [] }) as never);

    const res = await POST(req(VALID_BODY, { 'x-forwarded-for': '1.2.3.4' }));

    expect(res.status).toBe(429);
    expect(admin.from).not.toHaveBeenCalledWith('leads');
  });

  it.each([
    ['sin casilla: wants_updates false', {}, false],
    ['casilla marcada: wants_updates true', { wantsUpdates: true }, true],
    ['casilla desmarcada: wants_updates false', { wantsUpdates: false }, false],
  ])('opt-in de novedades — %s', async (_n, extra, expected) => {
    vi.mocked(createClient).mockResolvedValue(mockSupabase({ results: [{ data: null }] }) as never);
    const admin = mockSupabase({ results: [{ error: null }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await POST(req({ ...VALID_BODY, ...extra }));

    expect(res.status).toBe(200);
    expect(admin.from.mock.results[0].value.insert.mock.calls[0][0].wants_updates).toBe(expected);
  });

  describe('unidad, canal y visitante', () => {
    const UNIT_UUID = '11111111-1111-4111-8111-111111111111';
    const VISITOR_UUID = '22222222-2222-4222-8222-222222222222';
    const proyecto = () => mockSupabase({ results: [{ data: { id: 'project-1', name: 'Torre', owner_id: null } }] });
    const insertado = (admin: ReturnType<typeof mockSupabase>) => {
      const i = admin.from.mock.calls.findIndex(c => c[0] === 'leads');
      return admin.from.mock.results[i].value.insert.mock.calls[0][0];
    };

    it('guarda unit_id cuando es un uuid de una unidad del proyecto', async () => {
      vi.mocked(createClient).mockResolvedValue(proyecto() as never);
      const admin = mockSupabase({ results: [{ data: { id: UNIT_UUID } }, { error: null }] });
      vi.mocked(createAdminClient).mockReturnValue(admin as never);

      const res = await POST(req({ ...VALID_BODY, unitId: UNIT_UUID, unitName: 'N01-07' }));

      expect(res.status).toBe(200);
      expect(insertado(admin).unit_id).toBe(UNIT_UUID);
    });

    it('unitId que no es uuid (cliente viejo manda el código): guarda el lead con unit_id null', async () => {
      vi.mocked(createClient).mockResolvedValue(proyecto() as never);
      const admin = mockSupabase({ results: [{ error: null }] });
      vi.mocked(createAdminClient).mockReturnValue(admin as never);

      const res = await POST(req({ ...VALID_BODY, unitId: 'N01-07', unitName: 'N01-07' }));

      expect(res.status).toBe(200);
      expect(insertado(admin).unit_id).toBeNull();
      expect(insertado(admin).unit_name).toBe('N01-07');
    });

    it('uuid de unidad de otro proyecto: unit_id null', async () => {
      vi.mocked(createClient).mockResolvedValue(proyecto() as never);
      const admin = mockSupabase({ results: [{ data: null }, { error: null }] });
      vi.mocked(createAdminClient).mockReturnValue(admin as never);

      const res = await POST(req({ ...VALID_BODY, unitId: UNIT_UUID }));

      expect(res.status).toBe(200);
      expect(insertado(admin).unit_id).toBeNull();
    });

    it('guarda ref en minúsculas y visitor_id', async () => {
      vi.mocked(createClient).mockResolvedValue(proyecto() as never);
      const admin = mockSupabase({ results: [{ error: null }] });
      vi.mocked(createAdminClient).mockReturnValue(admin as never);

      const res = await POST(req({ ...VALID_BODY, ref: 'Pérez_Props', visitorId: VISITOR_UUID }));

      expect(res.status).toBe(200);
      expect(insertado(admin)).toMatchObject({ ref: 'perez-props', visitor_id: VISITOR_UUID });
    });

    it('base sin las columnas nuevas (SQL todavía sin correr): reintenta sin ref/visitor_id y no pierde el lead', async () => {
      vi.mocked(createClient).mockResolvedValue(proyecto() as never);
      const admin = mockSupabase({ results: [
        { error: { code: '42703', message: 'column "ref" of relation "leads" does not exist' } },
        { error: null },
      ] });
      vi.mocked(createAdminClient).mockReturnValue(admin as never);
      vi.spyOn(console, 'error').mockImplementation(() => {});

      const res = await POST(req({ ...VALID_BODY, ref: 'perez', visitorId: VISITOR_UUID }));

      expect(res.status).toBe(200);
      const retry = admin.from.mock.results[1].value.insert.mock.calls[0][0];
      expect(retry).not.toHaveProperty('ref');
      expect(retry).not.toHaveProperty('visitor_id');
      expect(retry.name).toBe('Ana Pérez');
    });

    describe('idioma', () => {
      const conAdmin = () => {
        vi.mocked(createClient).mockResolvedValue(
          mockSupabase({ results: [{ data: { id: 'project-1', name: 'Torre', owner_id: 'owner-1' } }] }) as never,
        );
        const admin = {
          ...mockSupabase({ results: [{ error: null }, { data: [] }] }), // insert del lead, miembros
          auth: { admin: { getUserById: vi.fn().mockResolvedValue({ data: { user: { email: 'dueño@example.com' } } }) } },
        };
        vi.mocked(createAdminClient).mockReturnValue(admin as never);
        return admin as unknown as ReturnType<typeof mockSupabase>;
      };

      it('guarda el idioma de la página', async () => {
        const admin = conAdmin();
        await POST(req({ ...VALID_BODY, locale: 'en' }));
        expect(insertado(admin).locale).toBe('en');
      });

      it('un formulario viejo sin idioma guarda castellano', async () => {
        const admin = conAdmin();
        await POST(req(VALID_BODY));
        expect(insertado(admin).locale).toBe('es');
      });

      it('un idioma desconocido no tira el lead: se guarda castellano', async () => {
        const admin = conAdmin();
        const res = await POST(req({ ...VALID_BODY, locale: 'pt' }));
        expect(res.status).toBe(200);
        expect(insertado(admin).locale).toBe('es');
      });

      it('el email al equipo dice que habla inglés', async () => {
        conAdmin();
        await POST(req({ ...VALID_BODY, locale: 'en' }));
        await enviados();
        expect(vi.mocked(sendEmail).mock.calls[0][0].html).toContain('Habla inglés');
      });

      it('el email al equipo de un lead en castellano no lleva la marca', async () => {
        conAdmin();
        await POST(req({ ...VALID_BODY, locale: 'es' }));
        await enviados();
        expect(vi.mocked(sendEmail).mock.calls[0][0].html).not.toContain('Habla inglés');
      });

      it('base sin leads.locale: el reintento también lo saca', async () => {
        vi.mocked(createClient).mockResolvedValue(proyecto() as never);
        const admin = mockSupabase({ results: [{ error: { code: '42703' } }, { error: null }] });
        vi.mocked(createAdminClient).mockReturnValue(admin as never);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        await POST(req({ ...VALID_BODY, locale: 'en' }));
        expect(admin.from.mock.results[1].value.insert.mock.calls[0][0]).not.toHaveProperty('locale');
      });
    });

    it('visitorId que no es uuid: visitor_id null', async () => {
      vi.mocked(createClient).mockResolvedValue(proyecto() as never);
      const admin = mockSupabase({ results: [{ error: null }] });
      vi.mocked(createAdminClient).mockReturnValue(admin as never);

      await POST(req({ ...VALID_BODY, visitorId: 'cualquier-cosa' }));

      expect(insertado(admin).visitor_id).toBeNull();
    });
  });

  it('rate-limit alcanzado: devuelve el 429 tal cual, sin insertar', async () => {
    const supabase = mockSupabase({ results: [] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    const { NextResponse } = await import('next/server');
    const limited = NextResponse.json({ error: 'Demasiados envíos' }, { status: 429 });
    vi.mocked(rateLimitOrRespond).mockResolvedValue(limited);

    const res = await POST(req(VALID_BODY, { 'x-forwarded-for': '1.2.3.4' }));

    expect(res.status).toBe(429);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('sin IP en la request: no rate-limitea y sigue el flujo normal', async () => {
    const supabase = mockSupabase({ results: [{ data: null }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ error: null }] }) as never);

    const res = await POST(req(VALID_BODY));

    expect(res.status).toBe(200);
    expect(rateLimitOrRespond).not.toHaveBeenCalled();
  });

  it('proyecto no encontrado: igual inserta el lead (project_id null), sin intentar notificar', async () => {
    const supabase = mockSupabase({ results: [{ data: null }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    const admin = mockSupabase({ results: [{ error: null }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await POST(req(VALID_BODY, { 'x-forwarded-for': '1.2.3.4' }));

    expect(res.status).toBe(200);
    await enviados();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(admin.from).toHaveBeenCalledTimes(1); // solo el insert; no se busca al dueño
  });

  it('error de la base al insertar: 500 con mensaje genérico (no filtra el de la base)', async () => {
    const supabase = mockSupabase({ results: [{ data: null }] });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ error: { message: 'insert failed' } }] }) as never);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await POST(req(VALID_BODY, { 'x-forwarded-for': '1.2.3.4' }));

    expect(res.status).toBe(500);
    const { error } = await res.json();
    expect(error).not.toContain('insert failed');
    expect(error).toMatch(/No pudimos/);
  });

  it('si falla el envío de email, la respuesta sigue siendo success (best-effort)', async () => {
    const supabase = mockSupabase({
      results: [{ data: { id: 'project-1', name: 'Torre del Mar', owner_id: 'owner-1' } }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    const insertOnly = mockSupabase({ results: [{ error: null }] });
    const admin = { ...insertOnly, auth: { admin: { getUserById: vi.fn().mockRejectedValue(new Error('supabase admin down')) } } };
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await POST(req(VALID_BODY, { 'x-forwarded-for': '1.2.3.4' }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
  });

  it('notifica también a gestores y administradores aceptados, no a editores ni pendientes', async () => {
    const supabase = mockSupabase({
      results: [{ data: { id: 'project-1', name: 'Torre del Mar', owner_id: 'owner-1' } }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    const members = [
      { user_id: 'gestor-1', role: 'gestor', status: 'accepted' },
      { user_id: 'admin-1', role: 'administrador', status: 'accepted' },
      { user_id: 'editor-1', role: 'editor', status: 'accepted' },
      { user_id: 'gestor-pend', role: 'gestor', status: 'pending' },
    ];
    const admin = {
      ...mockSupabase({ results: [{ error: null }, { data: members }] }), // insert del lead, miembros
      auth: { admin: { getUserById: vi.fn((id: string) => Promise.resolve({ data: { user: { email: `${id}@example.com` } } })) } },
    };
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await POST(req(VALID_BODY, { 'x-forwarded-for': '1.2.3.4' }));

    expect(res.status).toBe(200);
    await enviados();
    expect(sendEmail).toHaveBeenCalledTimes(3);
    const to = vi.mocked(sendEmail).mock.calls.map((c) => c[0].to).sort();
    expect(to).toEqual(['admin-1@example.com', 'gestor-1@example.com', 'owner-1@example.com']);
  });

  it('si falla la lectura de miembros, igual avisa al dueño', async () => {
    const supabase = mockSupabase({
      results: [{ data: { id: 'project-1', name: 'Torre del Mar', owner_id: 'owner-1' } }],
    });
    vi.mocked(createClient).mockResolvedValue(supabase as never);
    const admin = {
      ...mockSupabase({ results: [{ error: null }, { data: null, error: { message: 'boom' } }] }), // insert del lead, miembros
      auth: { admin: { getUserById: vi.fn().mockResolvedValue({ data: { user: { email: 'dueño@example.com' } } }) } },
    };
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await POST(req(VALID_BODY, { 'x-forwarded-for': '1.2.3.4' }));

    expect(res.status).toBe(200);
    await enviados();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'dueño@example.com' }));
  });
});

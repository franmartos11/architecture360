import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/company/server', () => ({ emailsOfUsers: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn() }));
vi.mock('@/lib/revalidate-project', () => ({ revalidateProjectBySlug: vi.fn() }));
vi.mock('@/lib/whatsapp-bot/repo', () => ({ encolar: vi.fn() }));

import { createAdminClient } from '@/lib/supabase/admin';
import { emailsOfUsers } from '@/lib/company/server';
import { sendEmail } from '@/lib/email';
import { revalidateProjectBySlug } from '@/lib/revalidate-project';
import { encolar } from '@/lib/whatsapp-bot/repo';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const llamar = (auth?: string) =>
  GET(new Request('http://x/api/cron/pruebas', { headers: auth ? { authorization: auth } : {} }));

const vencida = { id: 'c1', trial_ends_at: new Date(Date.now() - 3_600_000).toISOString(), verified_phone: '5493515550000', verified_wid: '5493515550000@c.us' };

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 's3cr3t');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://atrium.test');
  vi.mocked(createAdminClient).mockReset();
  vi.mocked(emailsOfUsers).mockReset().mockResolvedValue(new Map([['u1', 'ana@x.com']]));
  vi.mocked(sendEmail).mockReset().mockResolvedValue(undefined);
  vi.mocked(revalidateProjectBySlug).mockReset();
  vi.mocked(encolar).mockReset().mockResolvedValue({} as never);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/cron/pruebas', () => {
  it('sin el secreto: 401 y no toca nada', async () => {
    expect((await llamar()).status).toBe(401);
    expect((await llamar('Bearer otro')).status).toBe(401);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it('empresa vencida: despublica, invalida, reserva el aviso, manda mail y WhatsApp en la charla existente', async () => {
    const admin = mockSupabase({
      results: [
        { data: [{ id: 'p1', slug: 'torre' }] }, // projects publicados de pruebas vencidas
        { data: null }, // projects update
        { count: 0 }, // delete trial_codes vencidos
        { count: 0 }, // delete trial_code_attempts viejos
        { data: [vencida] }, // companies
        { data: [] }, // trial_notices previos
        { data: { id: 'bot1' } }, // wa_bots
        { error: null }, // insert trial_notices
        { data: [{ user_id: 'u1' }] }, // company_members
        { data: { id: 'conv1', contacto_wid: '5493515550000@c.us', contacto_numero: '5493515550000' } }, // wa_conversaciones
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await llamar('Bearer s3cr3t');

    expect(await res.json()).toEqual({ vencidas: 1, proyectosDespublicados: 1, codigosBorrados: 0, intentosBorrados: 0, avisos: 1, whatsapps: 1, mails: 1, errores: 0 });
    expect(admin.from.mock.results[1].value.update.mock.calls[0][0]).toEqual({ published: false });
    expect(admin.from.mock.results[1].value.in).toHaveBeenCalledWith('id', ['p1']);
    expect(revalidateProjectBySlug).toHaveBeenCalledWith('torre');
    expect(admin.from.mock.results[7].value.insert.mock.calls[0][0]).toEqual({ company_id: 'c1', kind: 'vencida' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = vi.mocked(sendEmail).mock.calls[0][0];
    expect(mail.to).toBe('ana@x.com');
    expect(mail.html).toContain('Tu prueba de Atrium terminó.');
    expect(mail.html).toContain('https://atrium.test/admin/proyectos');
    expect(encolar).toHaveBeenCalledWith(
      admin,
      expect.objectContaining({
        bot_id: 'bot1',
        conversacion_id: 'conv1',
        destino: '5493515550000@c.us',
        origen: 'bot',
        cuerpo: expect.stringContaining('Tu prueba de Atrium terminó.'),
      }),
    );
  });

  it('sin charla en el bot verificador: no encola (nunca el primer mensaje) y manda solo el mail', async () => {
    const admin = mockSupabase({
      results: [
        { data: [] },
        { count: 0 }, // delete trial_codes vencidos
        { count: 0 }, // delete trial_code_attempts viejos
        { data: [vencida] },
        { data: [] },
        { data: { id: 'bot1' } },
        { error: null },
        { data: [{ user_id: 'u1' }] },
        { data: null }, // sin conversación
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await llamar('Bearer s3cr3t');

    expect(await res.json()).toMatchObject({ avisos: 1, whatsapps: 0, mails: 1, errores: 0 });
    expect(encolar).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('una segunda corrida no repite nada: ni aviso, ni mail, ni WhatsApp', async () => {
    const admin = mockSupabase({
      results: [
        { data: [] }, // ya no hay proyectos publicados
        { count: 0 }, // delete trial_codes vencidos
        { count: 0 }, // delete trial_code_attempts viejos
        { data: [vencida] },
        { data: [{ company_id: 'c1', kind: 'vencida' }] }, // aviso ya enviado
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await llamar('Bearer s3cr3t');

    expect(await res.json()).toMatchObject({ avisos: 0, whatsapps: 0, mails: 0, errores: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(encolar).not.toHaveBeenCalled();
  });

  it('si otra corrida ya reservó el aviso (23505), no manda nada', async () => {
    const admin = mockSupabase({
      results: [{ data: [] }, { count: 0 }, { count: 0 }, { data: [vencida] }, { data: [] }, { data: null }, { error: { code: '23505' } }],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await llamar('Bearer s3cr3t');

    expect(await res.json()).toMatchObject({ avisos: 0, mails: 0, errores: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('prueba vigente a 3 días: avisa 7d y no despublica', async () => {
    const vigente = { ...vencida, trial_ends_at: new Date(Date.now() + 3 * 86_400_000).toISOString() };
    const admin = mockSupabase({
      results: [{ data: [] }, { count: 0 }, { count: 0 }, { data: [vigente] }, { data: [] }, { data: null }, { error: null }, { data: [{ user_id: 'u1' }] }, { data: null }],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await llamar('Bearer s3cr3t');

    expect(await res.json()).toMatchObject({ vencidas: 0, proyectosDespublicados: 0, avisos: 1, mails: 1 });
    expect(admin.from.mock.results[6].value.insert.mock.calls[0][0]).toEqual({ company_id: 'c1', kind: '7d' });
  });

  it('empresa vencida sin proyectos publicados: ningún update de proyectos; la consulta de avisos queda acotada a hoy + 8 días (el 7.º día de calendario entero)', async () => {
    const admin = mockSupabase({
      results: [{ data: [] }, { count: 0 }, { count: 0 }, { data: [vencida] }, { data: [{ company_id: 'c1', kind: 'vencida' }] }],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const antes = Date.now();
    const res = await llamar('Bearer s3cr3t');

    expect(await res.json()).toMatchObject({ vencidas: 1, proyectosDespublicados: 0, avisos: 0, errores: 0 });
    expect(admin.from).toHaveBeenCalledTimes(5); // sin update de proyectos
    const proyectos = admin.from.mock.results[0].value;
    expect(proyectos.update).not.toHaveBeenCalled();
    expect(proyectos.eq).toHaveBeenCalledWith('published', true);
    expect(proyectos.limit).toHaveBeenCalledWith(200);
    const empresas = admin.from.mock.results[3].value;
    const [col, tope] = empresas.lte.mock.calls[0] as [string, string];
    expect(col).toBe('trial_ends_at');
    expect(new Date(tope).getTime() - antes).toBeGreaterThan(8 * 86_400_000 - 5_000);
    expect(new Date(tope).getTime() - antes).toBeLessThan(8 * 86_400_000 + 5_000);
    expect(empresas.order).toHaveBeenCalledWith('trial_ends_at', { ascending: false });
    expect(empresas.limit).toHaveBeenCalledWith(200);
  });
  it('borra los códigos vencidos sin usar y los intentos de más de un día, y lo cuenta', async () => {
    const admin = mockSupabase({ results: [{ data: [] }, { count: 3 }, { count: 7 }, { data: [] }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const antes = Date.now();
    const res = await llamar('Bearer s3cr3t');

    expect(await res.json()).toMatchObject({ codigosBorrados: 3, intentosBorrados: 7, errores: 0 });
    expect(admin.from).toHaveBeenNthCalledWith(2, 'trial_codes');
    const codigos = admin.from.mock.results[1].value;
    expect(codigos.delete).toHaveBeenCalledWith({ count: 'exact' });
    expect(codigos.is).toHaveBeenCalledWith('used_at', null);
    const [colCod, hastaCod] = codigos.lt.mock.calls[0] as [string, string];
    expect(colCod).toBe('expires_at');
    expect(Math.abs(new Date(hastaCod).getTime() - antes)).toBeLessThan(5_000);

    expect(admin.from).toHaveBeenNthCalledWith(3, 'trial_code_attempts');
    const intentos = admin.from.mock.results[2].value;
    expect(intentos.delete).toHaveBeenCalledWith({ count: 'exact' });
    const [colInt, hastaInt] = intentos.lt.mock.calls[0] as [string, string];
    expect(colInt).toBe('at');
    expect(Math.abs(new Date(hastaInt).getTime() - (antes - 86_400_000))).toBeLessThan(5_000);
  });

  it('si la limpieza falla, lo registra y sigue con los avisos', async () => {
    const admin = mockSupabase({
      results: [{ data: [] }, { error: { message: 'x' } }, { error: { message: 'y' } }, { data: [vencida] }, { data: [{ company_id: 'c1', kind: 'vencida' }] }],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);

    const res = await llamar('Bearer s3cr3t');

    expect(await res.json()).toMatchObject({ vencidas: 1, codigosBorrados: 0, intentosBorrados: 0, errores: 2 });
    expect(admin.from).toHaveBeenCalledTimes(5);
  });

  it('el aviso de la semana lleva los días reales y la fecha se cuenta en Argentina', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T12:00:00Z')); // 9:00 AR
    try {
      const a5dias = { ...vencida, trial_ends_at: '2026-12-17T18:00:00Z' };
      const admin = mockSupabase({
        results: [{ data: [] }, { count: 0 }, { count: 0 }, { data: [a5dias] }, { data: [] }, { data: null }, { error: null }, { data: [{ user_id: 'u1' }] }],
      });
      vi.mocked(createAdminClient).mockReturnValue(admin as never);

      const res = await llamar('Bearer s3cr3t');

      expect(await res.json()).toMatchObject({ avisos: 1, mails: 1 });
      const mail = vi.mocked(sendEmail).mock.calls[0][0];
      expect(mail.subject).toBe('Te quedan 5 días de prueba en Atrium');
      expect(mail.html).toContain('Te quedan 5 días de prueba en Atrium.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('vence hoy más tarde (hora de Argentina): no manda "Mañana termina"', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T12:00:00Z')); // 9:00 AR
    try {
      const hoy = { ...vencida, trial_ends_at: '2026-12-12T18:00:00Z' }; // 15:00 AR
      const admin = mockSupabase({ results: [{ data: [] }, { count: 0 }, { count: 0 }, { data: [hoy] }, { data: [] }] });
      vi.mocked(createAdminClient).mockReturnValue(admin as never);

      const res = await llamar('Bearer s3cr3t');

      expect(await res.json()).toMatchObject({ vencidas: 0, avisos: 0, mails: 0 });
      expect(sendEmail).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

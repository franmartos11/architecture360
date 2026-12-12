import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { emailsOfUsers } from '@/lib/company/server';
import { sendEmail } from '@/lib/email';
import { escapeHtml } from '@/lib/sanitize';
import { siteUrl } from '@/lib/site-url';
import { revalidateProjectBySlug } from '@/lib/revalidate-project';
import { TRIAL_WARN_DAYS } from '@/lib/trial';
import { asuntoAviso, avisoQueToca, diasHastaVencer, textoAviso, type TrialNoticeKind } from '@/lib/trial-notices';
import { encolar } from '@/lib/whatsapp-bot/repo';

// Revisión diaria de las pruebas de 30 días (vercel.json → crons). Vercel la
// llama con "Authorization: Bearer <CRON_SECRET>"; sin esa variable la ruta no
// hace nada.
//
// 1. Los proyectos publicados de empresas en prueba vencida pasan a borrador
//    (idempotente: también cubre una prueba extendida que volvió a vencer).
// 2. Avisos de 7 días, 1 día y vencida, por mail a los administradores y por
//    WhatsApp. El aviso se reserva (insert en trial_notices) ANTES de mandarlo:
//    si dos corridas se pisan, una sola lo manda; si el envío falla, queda sin
//    reintento (mejor un aviso perdido que uno duplicado).
//    Por WhatsApp solo se escribe dentro de la charla que la persona abrió con
//    el número verificador de Atrium; nunca se manda un primer mensaje.
//    Qué aviso toca se decide por fecha de Argentina (ver lib/trial-notices).
// Antes de los avisos, limpieza: códigos de verificación vencidos sin usar e
// intentos fallidos de más de un día (best-effort: si falla, se sigue).
export const maxDuration = 60;

const MAX_POR_CORRIDA = 200;
const DAY_MS = 86_400_000;

type Empresa = { id: string; trial_ends_at: string; verified_phone: string | null; verified_wid: string | null };

export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || request.headers.get('authorization') !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const admin = createAdminClient();
  const ahora = new Date();
  const resultado = { vencidas: 0, proyectosDespublicados: 0, codigosBorrados: 0, intentosBorrados: 0, avisos: 0, whatsapps: 0, mails: 0, errores: 0 };

  // 1. Despublicar los proyectos todavía publicados de pruebas vencidas.
  // Se parte de los proyectos (no de las empresas) para que las ya bajadas no
  // cuesten nada ni llenen el tope.
  const { data: porBajar, error: errBajar } = await admin
    .from('projects')
    .select('id, slug, companies!inner(status, trial_ends_at)')
    .eq('published', true)
    .eq('companies.status', 'trial')
    .lte('companies.trial_ends_at', ahora.toISOString())
    .limit(MAX_POR_CORRIDA);
  if (errBajar) {
    resultado.errores++;
    console.error('[cron pruebas] no se pudieron leer los proyectos a despublicar', errBajar);
  } else if ((porBajar ?? []).length > 0) {
    const proyectos = porBajar as unknown as { id: string; slug: string }[];
    try {
      const { error: errBaja } = await admin
        .from('projects')
        .update({ published: false })
        .in('id', proyectos.map((p) => p.id));
      if (errBaja) throw errBaja;
      for (const p of proyectos) {
        resultado.proyectosDespublicados++;
        revalidateProjectBySlug(p.slug);
      }
    } catch (err) {
      resultado.errores++;
      console.error('[cron pruebas] no se pudieron despublicar los proyectos', err);
    }
  }

  // Limpieza de la verificación por WhatsApp.
  const { count: codigos, error: errCodigos } = await admin
    .from('trial_codes')
    .delete({ count: 'exact' })
    .is('used_at', null)
    .lt('expires_at', ahora.toISOString());
  if (errCodigos) {
    resultado.errores++;
    console.error('[cron pruebas] no se pudieron borrar los códigos vencidos', errCodigos);
  } else resultado.codigosBorrados = codigos ?? 0;
  const { count: intentos, error: errIntentos } = await admin
    .from('trial_code_attempts')
    .delete({ count: 'exact' })
    .lt('at', new Date(ahora.getTime() - DAY_MS).toISOString());
  if (errIntentos) {
    resultado.errores++;
    console.error('[cron pruebas] no se pudieron borrar los intentos viejos', errIntentos);
  } else resultado.intentosBorrados = intentos ?? 0;

  // Las que vencen dentro de la ventana del primer aviso y las vencidas, las
  // más recientes primero: las muy viejas ya fueron avisadas y pueden caerse.
  // La ventana va un día más allá de TRIAL_WARN_DAYS para cubrir el séptimo
  // día de calendario entero (el aviso se decide por fecha, no por horas).
  const { data, error } = await admin
    .from('companies')
    .select('id, trial_ends_at, verified_phone, verified_wid')
    .eq('status', 'trial')
    .not('trial_ends_at', 'is', null)
    .lte('trial_ends_at', new Date(ahora.getTime() + (TRIAL_WARN_DAYS + 1) * DAY_MS).toISOString())
    .order('trial_ends_at', { ascending: false })
    .limit(MAX_POR_CORRIDA);
  if (error) {
    console.error('[cron pruebas] no se pudieron leer las empresas', error);
    return NextResponse.json({ ...resultado, errores: resultado.errores + 1 });
  }
  const empresas = (data ?? []) as Empresa[];
  resultado.vencidas = empresas.filter((c) => new Date(c.trial_ends_at).getTime() <= ahora.getTime()).length;
  if (empresas.length === 0) return NextResponse.json(resultado);

  // 2. Avisos.
  const { data: previos, error: errPrevios } = await admin
    .from('trial_notices')
    .select('company_id, kind')
    .in('company_id', empresas.map((c) => c.id));
  if (errPrevios) {
    // Sin saber qué se mandó, mejor no avisar nada que repetir.
    console.error('[cron pruebas] no se pudieron leer los avisos enviados', errPrevios);
    return NextResponse.json({ ...resultado, errores: resultado.errores + 1 });
  }
  const enviadosPor = new Map<string, Set<TrialNoticeKind>>();
  for (const n of (previos ?? []) as { company_id: string; kind: TrialNoticeKind }[]) {
    if (!enviadosPor.has(n.company_id)) enviadosPor.set(n.company_id, new Set());
    enviadosPor.get(n.company_id)!.add(n.kind);
  }

  const pendientes = empresas
    .map((c) => ({ c, kind: avisoQueToca(c.trial_ends_at, ahora, enviadosPor.get(c.id) ?? new Set()) }))
    .filter((x): x is { c: Empresa; kind: TrialNoticeKind } => x.kind !== null);
  if (pendientes.length === 0) return NextResponse.json(resultado);

  const { data: bot, error: errBot } = await admin.from('wa_bots').select('id').eq('verifica_pruebas', true).limit(1).maybeSingle();
  if (errBot) console.error('[cron pruebas] no se pudo leer el bot verificador', errBot);
  const botId = (bot as { id: string } | null)?.id ?? null;

  for (const { c, kind } of pendientes) {
    try {
      const { error: errClaim } = await admin.from('trial_notices').insert({ company_id: c.id, kind });
      if (errClaim) {
        if (errClaim.code === '23505') continue; // otra corrida ya lo mandó
        throw errClaim;
      }
      resultado.avisos++;
      const dias = diasHastaVencer(c.trial_ends_at, ahora);
      const texto = textoAviso(kind, dias);
      resultado.mails += await avisarPorMail(admin, c.id, asuntoAviso(kind, dias), texto);
      if (botId && (await avisarPorWhatsapp(admin, botId, c, texto))) resultado.whatsapps++;
    } catch (err) {
      resultado.errores++;
      console.error('[cron pruebas] no se pudo avisar a', c.id, kind, err);
    }
  }

  return NextResponse.json(resultado);
}

type Admin = ReturnType<typeof createAdminClient>;

/** Cantidad de administradores a los que se les mandó. */
async function avisarPorMail(admin: Admin, companyId: string, asunto: string, texto: string): Promise<number> {
  const { data, error } = await admin.from('company_members').select('user_id').eq('company_id', companyId).eq('role', 'administrador');
  if (error) throw error;
  const ids = ((data ?? []) as { user_id: string }[]).map((m) => m.user_id);
  const correos = [...(await emailsOfUsers(ids)).values()];
  const link = `${siteUrl()}/admin/proyectos`;
  const html = `<p>${escapeHtml(texto)}</p><p><a href="${link}">Ir a mis proyectos</a></p>`;
  let enviados = 0;
  for (const to of correos) {
    try {
      await sendEmail({ to, subject: asunto, html });
      enviados++;
    } catch (err) {
      console.error('[cron pruebas] no se pudo mandar el mail a', to, err);
    }
  }
  return enviados;
}

/** true si encoló el mensaje en una charla existente del bot verificador. */
async function avisarPorWhatsapp(admin: Admin, botId: string, c: Empresa, texto: string): Promise<boolean> {
  const filtros = [c.verified_phone && `contacto_numero.eq.${c.verified_phone}`, c.verified_wid && `contacto_wid.eq.${c.verified_wid}`].filter(Boolean);
  if (filtros.length === 0) return false;
  const { data, error } = await admin
    .from('wa_conversaciones')
    .select('id, contacto_wid, contacto_numero')
    .eq('bot_id', botId)
    .or(filtros.join(','))
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  const conv = data as { id: string; contacto_wid: string | null; contacto_numero: string } | null;
  if (!conv) return false;
  await encolar(admin, {
    bot_id: botId,
    conversacion_id: conv.id,
    destino: conv.contacto_wid ?? conv.contacto_numero,
    cuerpo: texto,
    adjunto_url: null,
    origen: 'bot',
    autor_id: null,
  });
  return true;
}

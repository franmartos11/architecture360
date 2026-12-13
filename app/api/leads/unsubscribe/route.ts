import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyUnsubscribeToken } from '@/lib/unsubscribe-token';
import { serverError } from '@/lib/api-errors';
import { leadLocale } from '@/lib/lead-locale';
import type { Locale } from '@/lib/i18n/locales';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TITULO: Record<Locale, string> = { es: 'Novedades de la obra', en: 'Construction updates' };
const MENSAJES: Record<Locale, { invalido: string; listo: string; error: string }> = {
  es: {
    invalido: 'Este enlace de baja no es válido.',
    listo: 'Listo. No te mandamos más novedades de esta obra.',
    error: 'No pudimos procesar la baja. Probá de nuevo en un rato.',
  },
  en: {
    invalido: 'This unsubscribe link is not valid.',
    listo: "Done. We won't send you any more updates about this project.",
    error: "We couldn't process your request. Please try again in a little while.",
  },
};

function page(message: string, locale: Locale, status = 200): NextResponse {
  return new NextResponse(
    `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${TITULO[locale]}</title></head>` +
      `<body style="font-family:Arial,Helvetica,sans-serif;color:#1c1a17;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center"><p style="font-size:17px;max-width:420px">${message}</p></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }
  );
}

// Baja de las novedades de obra. Sin sesión: la autoriza el token firmado del
// link del correo (ver lib/unsubscribe-token.ts). Toca únicamente la fila de
// ese lead, y con service-role porque leads no tiene policy de UPDATE para
// usuarios. Es idempotente: darse de baja dos veces da el mismo "Listo".
//
// Un GET que escribe no es lo ideal (un preview de enlaces del cliente de
// correo podría dispararlo), pero acá el efecto es solo "dejar de mandarte
// correos", y los clientes de correo exigen que el link de baja funcione con
// un clic, sin pasos intermedios.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const leadId = searchParams.get('lead') ?? '';
  const token = searchParams.get('t') ?? '';
  // El idioma del lead viaja en el link; inválido o ausente = castellano.
  const locale = leadLocale(searchParams.get('lang'));
  const m = MENSAJES[locale];

  if (!UUID.test(leadId) || !verifyUnsubscribeToken(leadId, token)) {
    return page(m.invalido, locale, 400);
  }

  const { error } = await createAdminClient()
    .from('leads')
    .update({ updates_unsubscribed_at: new Date().toISOString() })
    .eq('id', leadId);
  if (error) return serverError(error, m.error);

  return page(m.listo, locale);
}

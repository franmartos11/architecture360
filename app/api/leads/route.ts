import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendEmail } from '@/lib/email';
import { parseJsonBody } from '@/lib/api-validate';
import { sanitizeText, sanitizeMultiline, escapeHtml } from '@/lib/sanitize';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { clientIp } from '@/lib/request-ip';
import { consultasEmailDe, extraSiFalta, leadRecipientIds } from '@/lib/lead-recipients';
import { companyLeadRecipientIds, type CompanyRole } from '@/lib/company-roles';
import { unitOfProject, isUuid } from '@/lib/analytics/project-unit';
import { normalizeRef } from '@/lib/analytics/ref';
import { leadLocale, marcaIdioma } from '@/lib/lead-locale';
import type { MemberRole } from '@/lib/project-roles';

import { DEFAULT_PROJECT_SLUG as PROJECT_SLUG } from '@/lib/constants';

const RATE_LIMIT_WINDOW_SECONDS = 10 * 60;
const RATE_LIMIT_MAX_LEADS = 5;
// Postgres: undefined_column.
const UNDEFINED_COLUMN = '42703';

// Límites de longitud generosos para un form de contacto real, pero que
// cortan un intento de mandar un payload de varios MB como "nombre".
const leadSchema = z.object({
  name: z.string().trim().min(1, 'Falta el nombre').max(200),
  email: z.email('Email inválido').max(254),
  phone: z.string().trim().min(1, 'Falta el teléfono').max(40),
  message: z.string().max(2000).optional(),
  unitName: z.string().max(100).optional(),
  method: z.string().max(50).optional(),
  source: z.string().max(50).optional(),
  // uuid real de la unidad (Unit.dbId). Texto libre a propósito: un cliente
  // viejo cacheado manda el código ("N01-07") y eso no puede tirar el lead.
  unitId: z.string().max(100).nullable().optional(),
  // Canal atribuido (?ref= / utm_source) y visitante anónimo del tracker.
  ref: z.string().max(60).nullable().optional(),
  visitorId: z.string().max(40).nullable().optional(),
  // Idioma de la página. Texto libre a propósito: un valor raro o un cliente
  // viejo sin el campo no puede tirar el lead (leadLocale cae en castellano).
  locale: z.string().max(10).optional(),
  projectSlug: z.string().max(100).optional(),
  // Opt-in explícito a las novedades de obra por correo. Sin esto en true no se
  // le manda nada, nunca (ver /api/admin/project/progress-notify).
  wantsUpdates: z.boolean().optional(),
});

export async function POST(request: Request) {
  const parsed = await parseJsonBody(request, leadSchema);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;

  const supabase = await createClient();
  const ip = clientIp(request);

  if (ip) {
    // Con el cliente de sesión (anon) esto devolvería siempre 0 en
    // silencio, no un error: "leads" no tiene policy de SELECT para
    // anon a propósito (para que nadie lea leads ajenos desde el
    // navegador), así que el conteo necesita el cliente de service-role.
    // Si el control mismo falla (base o RPC caída), el lead se guarda igual:
    // perder una consulta real cuesta más que dejar pasar algún spam. El
    // resto de las rutas sigue fallando cerrado (ver lib/rate-limit.ts).
    let limited: Response | null = null;
    try {
      limited = await rateLimitOrRespond(
        { key: `leads:ip:${ip}`, windowSeconds: RATE_LIMIT_WINDOW_SECONDS, max: RATE_LIMIT_MAX_LEADS },
        'Demasiados envíos seguidos — esperá unos minutos e intentá de nuevo.'
      );
    } catch (err) {
      console.error('[leads] falló el rate limit; el lead se guarda igual', err);
    }
    if (limited) return limited;
  }

  const slug = body.projectSlug || PROJECT_SLUG;
  let { data: project, error: projectError } = await supabase
    .from('projects')
    .select('id, name, owner_id, company_id')
    .eq('slug', slug)
    .maybeSingle();
  if (projectError?.code === UNDEFINED_COLUMN) {
    // La app salió antes que el SQL de empresas (projects.company_id no
    // existe): se lee como antes para no guardar el lead sin proyecto.
    console.error('[leads] projects.company_id no existe: el SQL de empresas NO está aplicado.');
    ({ data: project, error: projectError } = await supabase
      .from('projects')
      .select('id, name, owner_id')
      .eq('slug', slug)
      .maybeSingle());
  }

  const name = sanitizeText(body.name, 200);
  const unitId = await unitOfProject(body.unitId, project?.id);
  const ref = normalizeRef(body.ref) || null;
  const visitorId = isUuid(body.visitorId) ? body.visitorId : null;
  const locale = leadLocale(body.locale);
  const message = sanitizeMultiline(body.message, 2000) || null;

  // El insert va con service-role y NO con el cliente anon: la tabla ya no
  // tiene policy de insert pública (si la tuviera, cualquiera con la anon key
  // —que viaja en el bundle— podría pegarle a /rest/v1/leads salteándose la
  // validación, el sanitizado y el rate limit de esta ruta). Sin .select()
  // porque no se necesita la fila de vuelta.
  const row = {
    project_id: project?.id ?? null,
    name,
    email: body.email,
    phone: sanitizeText(body.phone, 40),
    message,
    unit_id: unitId,
    unit_name: sanitizeText(body.unitName, 100) || null,
    method: sanitizeText(body.method, 50) || null,
    source: sanitizeText(body.source, 50) || null,
    ip_address: ip,
    wants_updates: body.wantsUpdates === true,
  };
  let { error } = await createAdminClient().from('leads').insert({ ...row, ref, visitor_id: visitorId, locale });
  // 42703 = columna inexistente: el código llegó antes que el SQL de la
  // analítica (leads.ref / leads.visitor_id) o del idioma (leads.locale). Un lead real nunca se pierde por eso.
  if ((error as { code?: string } | null)?.code === '42703') {
    console.error('[leads] faltan las columnas de analítica en leads: correr los bloques 2026-11-24 y 2026-12-13 (leads.locale) de schema.sql', error);
    ({ error } = await createAdminClient().from('leads').insert(row));
  }

  if (error) {
    console.error('[leads] no se pudo guardar el lead', error);
    return NextResponse.json({ error: 'No pudimos enviar tu consulta. Probá de nuevo en un rato.' }, { status: 500 });
  }

  // Los emails salen después de responder (after): el lead ya está guardado y
  // quien completó el formulario no tiene por qué esperar a Resend, un correo
  // por destinatario. La función sigue viva hasta que terminan.
  const marca = marcaIdioma(locale);
  const owner = project?.owner_id || project?.company_id ? project : null;
  if (owner) after(async () => {
    const project = owner;
    // Con el cliente admin porque este endpoint es público (anon) y RLS no
    // le deja leer project_members ni company_members. Sin empresa, si falla la
    // lectura del equipo igual se avisa al dueño: perder el aviso de un lead es
    // peor que no avisar al equipo.
    try {
      const admin = createAdminClient();
      let recipientIds: string[];
      if (project.company_id) {
        // Proyecto de una empresa: avisan sus administradores y gestores. Si no
        // se puede leer el equipo no se avisa a nadie del equipo (no se cae al
        // dueño: puede que ya no esté en la empresa); el correo del proyecto sí.
        const { data, error: membersError } = await admin
          .from('company_members')
          .select('user_id, role')
          .eq('company_id', project.company_id);
        if (membersError) {
          console.error('[leads] no se pudieron leer los miembros de la empresa', membersError);
          recipientIds = [];
        } else {
          recipientIds = companyLeadRecipientIds((data ?? []) as { user_id: string; role: CompanyRole }[]);
        }
      } else {
        let members: { user_id: string; role: MemberRole; status: string }[] = [];
        try {
          const { data, error: membersError } = await admin
            .from('project_members')
            .select('user_id, role, status')
            .eq('project_id', project.id);
          if (membersError) throw membersError;
          members = (data ?? []) as typeof members;
        } catch (err) {
          console.error('[leads] no se pudieron leer los miembros del proyecto', err);
        }
        recipientIds = leadRecipientIds(project.owner_id, members);
      }

      // El correo de avisos del proyecto (si hay) va además del equipo, sin la
      // línea del panel: es alguien que atiende consultas sin cuenta.
      const datos = `<p><strong>${escapeHtml(name)}</strong> dejó sus datos en <strong>${escapeHtml(project.name)}</strong>.</p>
            ${marca ? `<p><strong>${marca}</strong></p>` : ''}
            <p>Email: ${escapeHtml(body.email)}<br>Teléfono: ${escapeHtml(sanitizeText(body.phone, 40))}</p>
            ${message ? `<p>Mensaje: ${escapeHtml(message)}</p>` : ''}`;
      const html = `${datos}
            <p>Entrá a tu panel de administración → Leads para ver el detalle.</p>`;
      const enviados: string[] = [];
      // Un try/catch por destinatario: que falle un email no corta a los demás.
      // escapeHtml en el html porque va directo a un email: name/message ya
      // están sanitizados (texto plano) para el insert, pero un email
      // interpreta HTML y un "<" o "&" suelto rompería el markup.
      for (const userId of recipientIds) {
        try {
          const { data: { user: recipient } } = await admin.auth.admin.getUserById(userId);
          if (recipient?.email) {
            await sendEmail({ to: recipient.email, subject: `Nuevo lead en ${project.name}`, html });
            enviados.push(recipient.email);
          }
        } catch (err) {
          console.error('[leads] no se pudo notificar a', userId, err);
        }
      }
      const extra = extraSiFalta(await consultasEmailDe(admin, project.id), enviados);
      if (extra) {
        try {
          await sendEmail({ to: extra, subject: `Nuevo lead en ${project.name}`, html: datos });
        } catch (err) {
          console.error('[leads] no se pudo notificar al correo de avisos del proyecto', err);
        }
      }
    } catch (err) {
      console.error('[leads] no se pudo notificar', err);
    }
  });

  return NextResponse.json({ success: true });
}

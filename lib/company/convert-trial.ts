import 'server-only';
import { after } from 'next/server';
import { emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { revalidateProjectBySlug } from '@/lib/revalidate-project';
import { escapeHtml } from '@/lib/sanitize';
import { sendEmail } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';

type Admin = ReturnType<typeof createAdminClient>;

export type ConvertResult =
  | { ok: true; name: string; requestedBy: string | null; expired: boolean }
  | { ok: false; reason: 'not_trial' }
  | { ok: false; reason: 'error'; error: unknown };

/**
 * Pasa una empresa en prueba (vigente o vencida) a cliente: aprobada, con el
 * cupo que se elija. Conserva trial_ends_at como historia. Es condicional a
 * `trial`, así que dos gestos a la vez no la convierten dos veces. Después
 * tira la caché pública de sus proyectos para que "Hecho con Atrium" se vaya
 * enseguida, y da por resuelto el pedido de pasar a cliente que haya quedado.
 * Lo usan la acción `convert` de Plataforma y aprobar un pedido pasar_a_cliente.
 */
export async function convertTrialToClient(admin: Admin, companyId: string, maxProjects: number, approvedBy: string): Promise<ConvertResult> {
  const { data, error } = await admin
    .from('companies')
    .update({ status: 'approved', max_projects: maxProjects, approved_at: new Date().toISOString(), approved_by: approvedBy })
    .eq('id', companyId)
    .eq('status', 'trial')
    .select('name, requested_by, trial_ends_at');
  if (error) return { ok: false, reason: 'error', error };
  if (!data || data.length === 0) return { ok: false, reason: 'not_trial' };

  // Lo de abajo no puede fallar la conversión, que ya está hecha.
  try {
    await admin
      .from('company_quota_requests')
      .update({ status: 'approved', resolved_at: new Date().toISOString() })
      .eq('company_id', companyId)
      .eq('tipo', 'pasar_a_cliente')
      .eq('status', 'pending');
    const { data: projects } = await admin.from('projects').select('slug').eq('company_id', companyId);
    for (const p of projects ?? []) if (typeof p.slug === 'string') revalidateProjectBySlug(p.slug);
  } catch (e) {
    console.error('[convertTrialToClient] posteriores a la conversión', companyId, e);
  }

  const row = data[0];
  // Si la prueba ya había vencido, el cron le despublicó los proyectos.
  const expired = typeof row.trial_ends_at === 'string' && new Date(row.trial_ends_at).getTime() <= Date.now();
  return { ok: true, name: row.name as string, requestedBy: typeof row.requested_by === 'string' ? row.requested_by : null, expired };
}

/**
 * El mail de "ya tenés acceso" a quien pidió la empresa. Después de responder.
 * `despublicados`: la empresa venía de una prueba vencida y sus proyectos
 * quedaron en borrador; se le avisa que los publique de nuevo.
 */
export function sendApprovalEmail(companyName: string, requestedBy: string | null, opts: { despublicados?: boolean } = {}) {
  if (!requestedBy) return;
  after(async () => {
    const to = (await emailsOfUsers([requestedBy])).get(requestedBy);
    if (!to) return;
    const link = `${siteUrl()}/admin/proyectos`;
    const despublicados = opts.despublicados
      ? '\n      <p>Tus proyectos quedaron despublicados: entrá al panel y publicalos de nuevo.</p>'
      : '';
    const html = `<p>Aprobamos a <strong>${escapeHtml(companyName)}</strong> en Atrium: ya podés crear proyectos.</p>${despublicados}
      <p><a href="${link}">Ir a mis proyectos</a></p>`;
    await sendEmail({ to, subject: 'Tu empresa ya tiene acceso a Atrium', html }).catch((err) =>
      console.error('[plataforma/empresas] no se pudo mandar el mail de aprobación', to, err)
    );
  });
}

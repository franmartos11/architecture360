import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, uuidSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { escapeHtml } from '@/lib/sanitize';
import { sendEmail } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';
import { convertTrialToClient, sendApprovalEmail } from '@/lib/company/convert-trial';

// maxProjects solo cuenta al aprobar un pedido de pasar a cliente (por defecto 1).
const bodySchema = z.object({
  action: z.enum(['approve', 'dismiss']),
  maxProjects: z.number('El cupo tiene que ser un número').int('El cupo tiene que ser un número entero').min(1, 'El cupo tiene que ser al menos 1').optional(),
});

const notFound = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });

// El admin global aprueba o descarta un pedido de cupo. Aprobar uno de pasar a
// cliente convierte la prueba en cliente, con el cupo que elija (por defecto 1). El cambio de estado es
// condicional a `pending`: un doble click no aprueba dos veces ni manda dos mails.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const platformAdmin = await requirePlatformAdmin();
  if (!platformAdmin) return notFound();

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return notFound();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const approve = parsed.data.action === 'approve';
  const status = approve ? 'approved' : 'dismissed';

  const admin = createAdminClient();
  const resolve = () =>
    admin
      .from('company_quota_requests')
      .update({ status, resolved_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'pending');
  const ALREADY = () => NextResponse.json({ error: 'Ese pedido ya se resolvió.' }, { status: 409 });

  if (!approve) {
    const { data: dismissed, error: dismissError } = await resolve().select('id');
    if (dismissError) return serverError(dismissError);
    if (!dismissed || dismissed.length === 0) return ALREADY();
    return NextResponse.json({ status });
  }

  const { data: changed, error } = await resolve().select('id, company_id, requested_by, requested_max, tipo');
  if (error) return serverError(error);
  if (!changed || changed.length === 0) return ALREADY();

  const requested = changed[0];
  const companyId = requested.company_id as string;

  // Si algo falla después de marcar el pedido, se lo devuelve a pendiente para
  // que se pueda reintentar (y la respuesta de error original no cambia).
  const revert = async () => {
    const { error: revertError } = await admin
      .from('company_quota_requests')
      .update({ status: 'pending', resolved_at: null })
      .eq('id', id)
      .eq('status', 'approved');
    if (revertError) console.error('[pedidos-cupo] no se pudo devolver el pedido a pendiente', id, revertError);
  };

  if (requested.tipo === 'pasar_a_cliente') {
    const result = await convertTrialToClient(admin, companyId, parsed.data.maxProjects ?? 1, platformAdmin.id);
    if (!result.ok) {
      await revert();
      if (result.reason === 'not_trial') return NextResponse.json({ error: 'La empresa ya no está en prueba.' }, { status: 409 });
      return serverError(result.error);
    }
    sendApprovalEmail(result.name, result.requestedBy, { despublicados: result.expired });
    return NextResponse.json({ status, maxProjects: parsed.data.maxProjects ?? 1 });
  }

  const { data: company, error: companyError } = await admin.from('companies').select('id, name, max_projects').eq('id', companyId).maybeSingle();
  if (companyError) { await revert(); return serverError(companyError); }
  if (!company) { await revert(); return notFound(); }

  // Aprobar nunca baja el cupo (si lo subieron a mano en el medio).
  const maxProjects = Math.max(company.max_projects as number, requested.requested_max as number);
  const { error: updateError } = await admin.from('companies').update({ max_projects: maxProjects }).eq('id', companyId);
  if (updateError) { await revert(); return serverError(updateError); }

  const requestedBy = requested.requested_by;
  if (typeof requestedBy === 'string') {
    const companyName = company.name as string;
    after(async () => {
      const to = (await emailsOfUsers([requestedBy])).get(requestedBy);
      if (!to) return;
      const link = `${siteUrl()}/admin/proyectos`;
      const html = `<p>Ya podés crear hasta ${maxProjects} proyectos en <strong>${escapeHtml(companyName)}</strong>.</p>
        <p><a href="${link}">Ir a mis proyectos</a></p>`;
      await sendEmail({ to, subject: 'Aprobamos tu pedido de más proyectos', html }).catch((err) =>
        console.error('[pedidos-cupo] no se pudo mandar el mail de aprobación', to, err)
      );
    });
  }

  return NextResponse.json({ status, maxProjects });
}

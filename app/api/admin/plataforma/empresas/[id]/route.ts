import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, uuidSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { escapeHtml, sanitizeText } from '@/lib/sanitize';
import { sendEmail } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';

const maxProjects = z.number().int('El cupo tiene que ser un número entero').min(0, 'El cupo no puede ser negativo');

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), maxProjects }),
  z.object({ action: z.literal('block') }),
  z.object({ action: z.literal('unblock') }),
  z.object({ action: z.literal('setQuota'), maxProjects }),
  z.object({
    action: z.literal('rename'),
    name: z.string().transform((v) => sanitizeText(v, 120)).pipe(z.string().min(1, 'Poné el nombre de la empresa')),
  }),
]);

const notFound = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });

// Gestos del admin global sobre una empresa: aprobar, bloquear, desbloquear, cupo y nombre.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const platformAdmin = await requirePlatformAdmin();
  if (!platformAdmin) return notFound();

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return notFound();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;

  const admin = createAdminClient();
  const { data: company, error: findError } = await admin
    .from('companies')
    .select('id, name, status, requested_by')
    .eq('id', id)
    .maybeSingle();
  if (findError) return serverError(findError);
  if (!company) return notFound();

  let update: Record<string, unknown>;
  let notify = false;
  switch (body.action) {
    case 'approve':
      // Bloqueada no se aprueba de nuevo (con mail de bienvenida): se desbloquea.
      if (company.status === 'blocked') {
        return NextResponse.json({ error: 'La empresa está bloqueada: usá Desbloquear.' }, { status: 409 });
      }
      if (company.status === 'approved') {
        // Ya aprobada: solo se ajusta el cupo, sin volver a avisar.
        update = { max_projects: body.maxProjects };
      } else {
        update = { status: 'approved', max_projects: body.maxProjects, approved_at: new Date().toISOString(), approved_by: platformAdmin.id };
        notify = true;
      }
      break;
    case 'block':
      update = { status: 'blocked' };
      break;
    case 'unblock':
      if (company.status !== 'blocked') return NextResponse.json({ error: 'La empresa no está bloqueada.' }, { status: 409 });
      update = { status: 'approved' };
      break;
    case 'setQuota':
      update = { max_projects: body.maxProjects };
      break;
    case 'rename':
      update = { name: body.name };
      break;
  }

  const { error } = await admin.from('companies').update(update).eq('id', id);
  if (error) return serverError(error);

  if (notify && typeof company.requested_by === 'string') {
    const requestedBy = company.requested_by;
    const companyName = company.name as string;
    after(async () => {
      const to = (await emailsOfUsers([requestedBy])).get(requestedBy);
      if (!to) return;
      const link = `${siteUrl()}/admin/proyectos`;
      const html = `<p>Aprobamos a <strong>${escapeHtml(companyName)}</strong> en Atrium: ya podés crear proyectos.</p>
        <p><a href="${link}">Ir a mis proyectos</a></p>`;
      await sendEmail({ to, subject: 'Tu empresa ya tiene acceso a Atrium', html }).catch((err) =>
        console.error('[plataforma/empresas] no se pudo mandar el mail de aprobación', to, err)
      );
    });
  }

  return NextResponse.json({ ok: true });
}

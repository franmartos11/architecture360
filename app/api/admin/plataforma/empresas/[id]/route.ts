import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, uuidSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { sanitizeText } from '@/lib/sanitize';
import { convertTrialToClient, sendApprovalEmail } from '@/lib/company/convert-trial';
import { revalidateProjectBySlug } from '@/lib/revalidate-project';

const maxProjects = z.number().int('El cupo tiene que ser un número entero').min(0, 'El cupo no puede ser negativo');

const DAY_MS = 24 * 60 * 60 * 1000;

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), maxProjects }),
  z.object({ action: z.literal('convert'), maxProjects: maxProjects.min(1, 'El cupo tiene que ser al menos 1') }),
  z.object({ action: z.literal('extendTrial'), days: z.union([z.literal(7), z.literal(15), z.literal(30)], 'Elegí 7, 15 o 30 días') }),
  z.object({ action: z.literal('block') }),
  z.object({ action: z.literal('unblock') }),
  z.object({ action: z.literal('setQuota'), maxProjects }),
  z.object({
    action: z.literal('rename'),
    name: z.string().transform((v) => sanitizeText(v, 120)).pipe(z.string().min(1, 'Poné el nombre de la empresa')),
  }),
]);

const NOT_TRIAL = () => NextResponse.json({ error: 'La empresa no está en prueba.' }, { status: 409 });
const notFound = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });

// Gestos del admin global sobre una empresa: aprobar, pasar una prueba a cliente, extenderla, bloquear, desbloquear, cupo y nombre.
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
    .select('id, name, status, requested_by, trial_ends_at, approved_at')
    .eq('id', id)
    .maybeSingle();
  if (findError) return serverError(findError);
  if (!company) return notFound();

  // Aprobar una empresa en prueba es pasarla a cliente: mismo camino que `convert`
  // (caché pública, pedido pendiente y mail de aprobación).
  if (body.action === 'convert' || (body.action === 'approve' && company.status === 'trial')) {
    if (company.status !== 'trial') return NOT_TRIAL();
    // Un cliente sin cupo no puede ni ver su proyecto de la prueba publicado.
    if (body.maxProjects < 1) return NextResponse.json({ error: 'El cupo tiene que ser al menos 1' }, { status: 400 });
    const result = await convertTrialToClient(admin, id, body.maxProjects, platformAdmin.id);
    if (!result.ok) return result.reason === 'not_trial' ? NOT_TRIAL() : serverError(result.error);
    sendApprovalEmail(result.name, result.requestedBy, { despublicados: result.expired });
    return NextResponse.json({ ok: true });
  }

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
    case 'extendTrial': {
      // Se suma desde el vencimiento (o desde hoy si ya venció). Sus proyectos
      // siguen sin publicar: los vuelve a publicar la empresa.
      if (company.status !== 'trial') return NOT_TRIAL();
      const base = Math.max(company.trial_ends_at ? new Date(company.trial_ends_at as string).getTime() : 0, Date.now());
      // Condicional a trial: si en el medio la pasaron a cliente o la
      // bloquearon, no se le pone un vencimiento nuevo.
      const { data: extended, error: extendError } = await admin
        .from('companies')
        .update({ trial_ends_at: new Date(base + body.days * DAY_MS).toISOString() })
        .eq('id', id)
        .eq('status', 'trial')
        .select('id');
      if (extendError) return serverError(extendError);
      if (!extended || extended.length === 0) return NOT_TRIAL();
      // Con la fecha nueva, los avisos de 7 días, 1 día y vencida vuelven a tocar.
      const { error: noticesError } = await admin.from('trial_notices').delete().eq('company_id', id);
      if (noticesError) console.error('[plataforma/empresas] no se pudieron borrar los avisos de la prueba', id, noticesError);
      return NextResponse.json({ ok: true });
    }
    case 'block':
      update = { status: 'blocked' };
      break;
    case 'unblock':
      if (company.status !== 'blocked') return NextResponse.json({ error: 'La empresa no está bloqueada.' }, { status: 409 });
      // Una prueba bloqueada (nunca aprobada) vuelve a ser prueba, con su
      // mismo vencimiento: desbloquear no la hace cliente.
      update = { status: company.trial_ends_at != null && company.approved_at == null ? 'trial' : 'approved' };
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

  // El cron solo baja los sitios de las pruebas (status trial): una prueba
  // bloqueada se baja acá, o quedaría en línea para siempre.
  if (body.action === 'block' && company.status === 'trial') await unpublishCompanyProjects(admin, id);

  if (notify) sendApprovalEmail(company.name as string, typeof company.requested_by === 'string' ? company.requested_by : null);

  return NextResponse.json({ ok: true });
}

/** Pasa a borrador los proyectos publicados de la empresa y tira su caché. Best-effort: el bloqueo ya está hecho. */
async function unpublishCompanyProjects(admin: ReturnType<typeof createAdminClient>, companyId: string) {
  try {
    const { data, error } = await admin
      .from('projects')
      .update({ published: false })
      .eq('company_id', companyId)
      .eq('published', true)
      .select('slug');
    if (error) throw error;
    for (const p of (data ?? []) as { slug: string | null }[]) if (typeof p.slug === 'string') revalidateProjectBySlug(p.slug);
  } catch (err) {
    console.error('[plataforma/empresas] no se pudieron despublicar los proyectos de la prueba bloqueada', companyId, err);
  }
}

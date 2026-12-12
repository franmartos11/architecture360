import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { getWorkingCompany, type MyCompany } from '@/lib/company/server';
import { loadPendingQuotaRequest } from '@/lib/company/quota-request';
import { notCompanyAdmin } from '@/lib/company/responses';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { sanitizeText, escapeHtml } from '@/lib/sanitize';
import { sendEmail } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';
import { PLATFORM_ADMIN_EMAILS } from '@/lib/platform-admin';

const UNIQUE_VIOLATION = '23505';
const ALREADY_REQUESTED = 'Ya pediste más proyectos; te avisamos cuando lo veamos.';
const ALREADY_ASKED_TO_CONTINUE = 'Ya pediste seguir. Te escribimos en breve.';

const requestedMaxSchema = z.number('Poné cuántos proyectos querés tener').int('Tiene que ser un número entero').min(1, 'Tiene que ser al menos 1');

// tipo 'cupo' (por defecto) pide más proyectos; 'pasar_a_cliente' es de la
// empresa en prueba que quiere seguir (el cupo es 1: lo fija la plataforma al aprobar).
const bodySchema = z.object({
  tipo: z.enum(['cupo', 'pasar_a_cliente']).optional().default('cupo'),
  requestedMax: z.unknown().optional(),
  note: z.string().optional(),
});

// Pedir más cupo es cosa del administrador de una empresa aprobada; pedir pasar
// a cliente, del de una en prueba (vigente o vencida). En modo soporte no: el
// admin global no pide cupo para sí mismo.
async function companyForQuota(allowTrial = false): Promise<
  { company: MyCompany; userId: string; email: string | undefined; support: boolean } | { error: NextResponse }
> {
  const working = await getWorkingCompany();
  if (!working) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  const { company, support } = working;
  const statusOk = company?.status === 'approved' || (allowTrial && company?.status === 'trial');
  if (!support && (!company || !statusOk || company.role !== 'administrador')) return { error: notCompanyAdmin() };
  return { company: company as MyCompany, userId: working.user.id, email: working.user.email, support: !!support };
}

// El pedido pendiente de la empresa, si hay. En soporte: nada, sin consultar.
export async function GET() {
  const ctx = await companyForQuota();
  if ('error' in ctx) return ctx.error;
  if (ctx.support) return NextResponse.json({ request: null });

  try {
    return NextResponse.json({ request: await loadPendingQuotaRequest(ctx.company.id) });
  } catch (e) {
    return serverError(e);
  }
}

export async function POST(request: Request) {
  const ctx = await companyForQuota(true);
  if ('error' in ctx) return ctx.error;
  if (ctx.support) {
    return NextResponse.json({ error: 'Estás en modo soporte: el pedido de cupo lo hace la empresa.' }, { status: 403 });
  }
  const { company } = ctx;

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const { tipo } = parsed.data;
  const note = sanitizeText(parsed.data.note ?? '', 1000);
  const pasar = tipo === 'pasar_a_cliente';

  // La empresa en prueba solo puede pedir pasar a cliente; la ya cliente, solo cupo.
  if (company.status === 'trial' && !pasar) return notCompanyAdmin();
  if (company.status === 'approved' && pasar) return NextResponse.json({ error: 'Tu empresa ya es cliente.' }, { status: 409 });

  let requestedMax = 1;
  if (!pasar) {
    const max = validateJson({ requestedMax: parsed.data.requestedMax }, z.object({ requestedMax: requestedMaxSchema }));
    if ('error' in max) return max.error;
    requestedMax = max.data.requestedMax;
    if (requestedMax <= company.maxProjects) {
      return NextResponse.json({ error: `Tiene que ser más que tu cupo actual (${company.maxProjects}).` }, { status: 400 });
    }
  }

  // Un solo pedido pendiente por empresa: lo garantiza un índice único parcial.
  const { data, error } = await createAdminClient()
    .from('company_quota_requests')
    .insert({ company_id: company.id, requested_by: ctx.userId, requested_max: requestedMax, tipo, note: note || null })
    .select('id')
    .single();
  if (error) {
    if (error.code === UNIQUE_VIOLATION) return NextResponse.json({ error: pasar ? ALREADY_ASKED_TO_CONTINUE : ALREADY_REQUESTED }, { status: 409 });
    return serverError(error);
  }

  const companyName = company.name;
  const requesterEmail = ctx.email;
  after(async () => {
    const link = `${siteUrl()}/admin/plataforma`;
    const what = pasar
      ? `quiere pasar a cliente: terminó o está por terminar su prueba`
      : `pidió pasar de ${company.maxProjects} a ${requestedMax} proyectos`;
    const html = `<p><strong>${escapeHtml(companyName)}</strong> ${what} (${escapeHtml(requesterEmail ?? 'sin mail')}).</p>
      ${note ? `<p>${escapeHtml(note)}</p>` : ''}
      <p><a href="${link}">Revisar en el panel de plataforma</a></p>`;
    await Promise.all(
      PLATFORM_ADMIN_EMAILS.map((to) =>
        sendEmail({ to, subject: pasar ? `${companyName} quiere pasar a cliente` : `${companyName} pidió más cupo: ${requestedMax} proyectos`, html }).catch((err) =>
          console.error('[empresa/cupo] no se pudo avisar al admin', to, err)
        )
      )
    );
  });

  return NextResponse.json({ id: data.id }, { status: 201 });
}

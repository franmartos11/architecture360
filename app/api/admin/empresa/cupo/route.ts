import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { getWorkingCompany, type MyCompany } from '@/lib/company/server';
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

const bodySchema = z.object({
  requestedMax: z.number('Poné cuántos proyectos querés tener').int('Tiene que ser un número entero').min(1, 'Tiene que ser al menos 1'),
  note: z.string().optional(),
});

// Pedir más cupo es cosa del administrador de una empresa aprobada. En modo
// soporte no: el admin global no pide cupo para sí mismo.
async function companyForQuota(): Promise<
  { company: MyCompany; userId: string; email: string | undefined; support: boolean } | { error: NextResponse }
> {
  const working = await getWorkingCompany();
  if (!working) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  const { company, support } = working;
  if (!support && (!company || company.status !== 'approved' || company.role !== 'administrador')) return { error: notCompanyAdmin() };
  return { company: company as MyCompany, userId: working.user.id, email: working.user.email, support: !!support };
}

// El pedido pendiente de la empresa, si hay. En soporte: nada, sin consultar.
export async function GET() {
  const ctx = await companyForQuota();
  if ('error' in ctx) return ctx.error;
  if (ctx.support) return NextResponse.json({ request: null });

  const { data, error } = await createAdminClient()
    .from('company_quota_requests')
    .select('id, requested_max, note, created_at')
    .eq('company_id', ctx.company.id)
    .eq('status', 'pending')
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return NextResponse.json({ request: null });
  return NextResponse.json({
    request: {
      id: data.id as string,
      requestedMax: data.requested_max as number,
      note: (data.note as string | null) ?? null,
      createdAt: data.created_at as string,
    },
  });
}

export async function POST(request: Request) {
  const ctx = await companyForQuota();
  if ('error' in ctx) return ctx.error;
  if (ctx.support) {
    return NextResponse.json({ error: 'Estás en modo soporte: el pedido de cupo lo hace la empresa.' }, { status: 403 });
  }
  const { company } = ctx;

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const { requestedMax } = parsed.data;
  const note = sanitizeText(parsed.data.note ?? '', 1000);

  if (requestedMax <= company.maxProjects) {
    return NextResponse.json({ error: `Tiene que ser más que tu cupo actual (${company.maxProjects}).` }, { status: 400 });
  }

  // Un solo pedido pendiente por empresa: lo garantiza un índice único parcial.
  const { data, error } = await createAdminClient()
    .from('company_quota_requests')
    .insert({ company_id: company.id, requested_by: ctx.userId, requested_max: requestedMax, note: note || null })
    .select('id')
    .single();
  if (error) {
    if (error.code === UNIQUE_VIOLATION) return NextResponse.json({ error: ALREADY_REQUESTED }, { status: 409 });
    return serverError(error);
  }

  const companyName = company.name;
  const requesterEmail = ctx.email;
  after(async () => {
    const link = `${siteUrl()}/admin/plataforma`;
    const html = `<p><strong>${escapeHtml(companyName)}</strong> pidió pasar de ${company.maxProjects} a ${requestedMax} proyectos (${escapeHtml(requesterEmail ?? 'sin mail')}).</p>
      ${note ? `<p>${escapeHtml(note)}</p>` : ''}
      <p><a href="${link}">Revisar en el panel de plataforma</a></p>`;
    await Promise.all(
      PLATFORM_ADMIN_EMAILS.map((to) =>
        sendEmail({ to, subject: `${companyName} pidió más cupo: ${requestedMax} proyectos`, html }).catch((err) =>
          console.error('[empresa/cupo] no se pudo avisar al admin', to, err)
        )
      )
    );
  });

  return NextResponse.json({ id: data.id }, { status: 201 });
}

import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { requireCompanyAdmin, emailsOfUsers } from '@/lib/company/server';
import { notCompanyAdmin } from '@/lib/company/responses';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, emailSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { escapeHtml } from '@/lib/sanitize';
import { sendEmail } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';
import { COMPANY_ROLES, COMPANY_ROLE_LABELS, isCompanyRole } from '@/lib/company-roles';

const UNIQUE_VIOLATION = '23505';
const ALREADY_INVITED = 'Ya hay una invitación pendiente para ese mail.';
const ALREADY_MEMBER = 'Ese mail ya es miembro de la empresa.';
const conflict = (error: string) => NextResponse.json({ error }, { status: 409 });

const bodySchema = z.object({
  // Se guarda siempre en minúsculas (la tabla lo exige con un check).
  email: z.string().trim().toLowerCase().pipe(emailSchema),
  role: z.string().refine(isCompanyRole, { message: `Rol inválido (${COMPANY_ROLES.join(', ')})` }),
});

// Invita por mail a sumarse a la empresa. El invitado la acepta desde /admin/acceso.
export async function POST(request: Request) {
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();
  const { user, company } = mine;

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const { email } = parsed.data;
  const role = parsed.data.role as (typeof COMPANY_ROLES)[number];

  const limited = await rateLimitOrRespond({ key: `empresa-invitar:user:${user.id}`, windowSeconds: 3600, max: 20 });
  if (limited) return limited;

  const admin = createAdminClient();

  // ¿Ya es miembro? Los mails viven en auth, así que se comparan los de los miembros actuales.
  const { data: members, error: membersError } = await admin.from('company_members').select('user_id').eq('company_id', company.id);
  if (membersError) return serverError(membersError);
  const emails = await emailsOfUsers((members ?? []).map((m) => m.user_id as string));
  if ([...emails.values()].some((e) => e.toLowerCase() === email)) return conflict(ALREADY_MEMBER);

  const { data: pending, error: pendingError } = await admin
    .from('company_invitations')
    .select('id')
    .eq('company_id', company.id)
    .eq('email', email)
    .eq('status', 'pending')
    .maybeSingle();
  if (pendingError) return serverError(pendingError);
  if (pending) return conflict(ALREADY_INVITED);

  const { error: insertError } = await admin
    .from('company_invitations')
    .insert({ company_id: company.id, email, role, invited_by: user.id });
  if (insertError) {
    // Carrera con el chequeo de arriba: el índice único parcial es la red de seguridad.
    if (insertError.code === UNIQUE_VIOLATION) return conflict(ALREADY_INVITED);
    return serverError(insertError);
  }

  after(async () => {
    const link = `${siteUrl()}/admin/acceso`;
    const html = `<p>Te invitaron a sumarte a <strong>${escapeHtml(company.name)}</strong> en Atrium como ${escapeHtml(COMPANY_ROLE_LABELS[role])}.</p>
      <p><a href="${link}">Aceptar la invitación</a></p>
      <p>Entrá con este mismo mail (${escapeHtml(email)}); si todavía no tenés cuenta, creala con él.</p>`;
    await sendEmail({ to: email, subject: `Te invitaron a ${company.name} en Atrium`, html }).catch((err) =>
      console.error('[empresa/invitaciones] no se pudo mandar el mail', email, err)
    );
  });

  return NextResponse.json({ ok: true }, { status: 201 });
}

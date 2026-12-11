import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { requireCompanyAdmin } from '@/lib/company/server';
import { notCompanyAdmin } from '@/lib/company/responses';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, emailSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { sendInvitationEmail } from '@/lib/company/invitation-email';
import { loadMemberAccounts } from '@/lib/company/member-accounts';
import { COMPANY_ROLES, isCompanyRole, type CompanyRole } from '@/lib/company-roles';
import { MAX_INVITES, type InviteResult } from '@/lib/company/invite-emails';

const UNIQUE_VIOLATION = '23505';
const ALREADY_INVITED = 'Ya hay una invitación pendiente para ese mail.';
const ALREADY_MEMBER = 'Ese mail ya es miembro de la empresa.';
const NONE_INVITED = 'Ninguno de esos mails se pudo invitar.';

// Se guarda siempre en minúsculas (la tabla lo exige con un check).
const mail = z.string().trim().toLowerCase().pipe(emailSchema);
const bodySchema = z.object({
  // Uno (email) o varios (emails, hasta MAX_INVITES) con el mismo rol.
  email: mail.optional(),
  emails: z.array(mail).min(1).max(MAX_INVITES).optional(),
  role: z.string().refine(isCompanyRole, { message: `Rol inválido (${COMPANY_ROLES.join(', ')})` }),
}).refine((b) => !!b.email !== !!b.emails, { message: 'Mandá email o emails' });

/**
 * Invita por mail a sumarse a la empresa (el invitado la acepta desde
 * /admin/acceso). Responde qué pasó con cada mail: 201 si se invitó al menos
 * uno; 409 si ninguno (ya miembros o ya invitados); 429 si se pasó del límite
 * antes de invitar a nadie.
 */
export async function POST(request: Request) {
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();
  const { user, company } = mine;

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const emails = [...new Set(parsed.data.emails ?? [parsed.data.email as string])];
  const role = parsed.data.role as CompanyRole;

  const admin = createAdminClient();

  // ¿Ya son miembros? Los mails viven en auth: se comparan los de los miembros actuales.
  const { data: members, error: membersError } = await admin.from('company_members').select('user_id').eq('company_id', company.id);
  if (membersError) return serverError(membersError);
  const accounts = await loadMemberAccounts(company.id, (members ?? []).map((m) => m.user_id as string));
  const memberEmails = new Set([...accounts.values()].map((a) => a.email?.toLowerCase()).filter(Boolean));

  const { data: pending, error: pendingError } = await admin
    .from('company_invitations')
    .select('email')
    .eq('company_id', company.id)
    .in('email', emails)
    .eq('status', 'pending');
  if (pendingError) return serverError(pendingError);
  const pendingEmails = new Set((pending ?? []).map((p) => p.email as string));

  const resultados: InviteResult[] = [];
  let limitado: NextResponse | null = null;
  for (const email of emails) {
    if (memberEmails.has(email)) { resultados.push({ email, estado: 'ya_miembro' }); continue; }
    if (pendingEmails.has(email)) { resultados.push({ email, estado: 'ya_invitada' }); continue; }
    // Cada invitación cuenta para el límite (20 por hora, compartido con Reenviar).
    if (limitado || (limitado = await rateLimitOrRespond({ key: `empresa-invitar:user:${user.id}`, windowSeconds: 3600, max: 20 }))) {
      resultados.push({ email, estado: 'limite' });
      continue;
    }
    const { error: insertError } = await admin
      .from('company_invitations')
      .insert({ company_id: company.id, email, role, invited_by: user.id });
    if (!insertError) { resultados.push({ email, estado: 'invitada' }); continue; }
    // Carrera con el chequeo de arriba: el índice único parcial es la red de seguridad.
    if (insertError.code === UNIQUE_VIOLATION) { resultados.push({ email, estado: 'ya_invitada' }); continue; }
    if (!resultados.some((r) => r.estado === 'invitada')) return serverError(insertError);
    console.error('[empresa/invitaciones] no se pudo guardar', email, insertError);
    resultados.push({ email, estado: 'error' });
  }

  const invitadas = resultados.filter((r) => r.estado === 'invitada').map((r) => r.email);
  if (invitadas.length) {
    after(async () => {
      for (const email of invitadas) {
        await sendInvitationEmail({ companyName: company.name, email, role }).catch((err) =>
          console.error('[empresa/invitaciones] no se pudo mandar el mail', email, err)
        );
      }
    });
    return NextResponse.json({ ok: true, resultados }, { status: 201 });
  }
  if (limitado && resultados.every((r) => r.estado !== 'ya_miembro' && r.estado !== 'ya_invitada')) return limitado;
  const error = emails.length === 1
    ? (resultados[0].estado === 'ya_miembro' ? ALREADY_MEMBER : resultados[0].estado === 'ya_invitada' ? ALREADY_INVITED : NONE_INVITED)
    : NONE_INVITED;
  return NextResponse.json({ error, resultados }, { status: 409 });
}

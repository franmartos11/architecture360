import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin, findUserByEmail } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, uuidSchema, emailSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { escapeHtml } from '@/lib/sanitize';
import { sendEmail } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';
import { COMPANY_ROLES, COMPANY_ROLE_LABELS, decideAddToCompany, isCompanyRole, type CompanyRole } from '@/lib/company-roles';

const UNIQUE_VIOLATION = '23505';
const notFound = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });
const conflict = (body: Record<string, unknown>) => NextResponse.json(body, { status: 409 });

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().pipe(emailSchema),
  role: z.string().refine(isCompanyRole, { message: `Rol inválido (${COMPANY_ROLES.join(', ')})` }),
  // Confirmación de mover a alguien que ya está en otra empresa.
  move: z.boolean().optional(),
});

function sendLater(to: string, subject: string, html: string) {
  after(async () => {
    await sendEmail({ to, subject, html }).catch((err) =>
      console.error('[plataforma/miembros] no se pudo mandar el mail', to, err)
    );
  });
}

// El admin global suma una persona a una empresa por mail:
// - sin cuenta → invitación pendiente (la acepta al registrarse, en /admin/acceso);
// - con cuenta y sin empresa → entra directo;
// - en otra empresa → se mueve, con confirmación (move: true), salvo que esa
//   empresa quede sin administrador o sin nadie con proyectos.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const platformAdmin = await requirePlatformAdmin();
  if (!platformAdmin) return notFound();

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return notFound();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const { email, move } = parsed.data;
  const role = parsed.data.role as CompanyRole;

  const admin = createAdminClient();
  const { data: company, error: companyError } = await admin.from('companies').select('id, name').eq('id', id).maybeSingle();
  if (companyError) return serverError(companyError);
  if (!company) return notFound();
  const companyName = company.name as string;

  let user: { id: string; email: string } | null;
  try {
    user = await findUserByEmail(email);
  } catch (err) {
    return serverError(err);
  }

  // Sin cuenta: invitación, igual que la de un administrador de empresa.
  if (!user) {
    const { error: inviteError } = await admin
      .from('company_invitations')
      .insert({ company_id: id, email, role, invited_by: platformAdmin.id });
    if (inviteError) {
      if (inviteError.code === UNIQUE_VIOLATION) return conflict({ error: 'Ya hay una invitación pendiente para ese mail.' });
      return serverError(inviteError);
    }
    const link = `${siteUrl()}/admin/acceso`;
    sendLater(
      email,
      `Te invitaron a ${companyName} en Atrium`,
      `<p>Te invitaron a sumarte a <strong>${escapeHtml(companyName)}</strong> en Atrium como ${escapeHtml(COMPANY_ROLE_LABELS[role])}.</p>
      <p><a href="${link}">Aceptar la invitación</a></p>
      <p>Creá tu cuenta con este mismo mail (${escapeHtml(email)}).</p>`
    );
    return NextResponse.json({ result: 'invited' }, { status: 201 });
  }

  const { data: membership, error: membershipError } = await admin
    .from('company_members')
    .select('company_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (membershipError) return serverError(membershipError);

  let current: Parameters<typeof decideAddToCompany>[2] = null;
  let oldCompanyName = '';
  if (membership) {
    const oldId = membership.company_id as string;
    const [{ data: oldMembers, error: e1 }, { count, error: e2 }, { data: oldCompany, error: e3 }] = await Promise.all([
      admin.from('company_members').select('user_id, role').eq('company_id', oldId),
      admin.from('projects').select('id', { count: 'exact', head: true }).eq('company_id', oldId),
      admin.from('companies').select('name').eq('id', oldId).maybeSingle(),
    ]);
    const readError = e1 ?? e2 ?? e3;
    if (readError) return serverError(readError);
    current = {
      companyId: oldId,
      members: (oldMembers ?? []).filter((m) => isCompanyRole(m.role)) as { user_id: string; role: CompanyRole }[],
      projectCount: count ?? 0,
    };
    oldCompanyName = (oldCompany?.name as string | undefined) ?? 'otra empresa';
  }

  const decision = decideAddToCompany(user.id, id, current);
  switch (decision.kind) {
    case 'already':
      return conflict({ error: `Ya es miembro de ${companyName}.` });
    case 'lastAdmin':
      return conflict({ error: `Es la única persona administradora de ${oldCompanyName}. Nombrá a otra antes de moverla.` });
    case 'onlyPersonWithProjects':
      return conflict({
        error: `Es la única persona de ${oldCompanyName}, que tiene ${current!.projectCount} ${current!.projectCount === 1 ? 'proyecto' : 'proyectos'}. Sumá a otra persona ahí antes de moverla.`,
      });
    case 'move':
      if (!move) return conflict({ error: `Está en ${oldCompanyName}.`, needsMove: true, fromCompany: oldCompanyName });
      break;
  }

  if (decision.kind === 'add') {
    const { error: insertError } = await admin.from('company_members').insert({ company_id: id, user_id: user.id, role });
    if (insertError) {
      if (insertError.code === UNIQUE_VIOLATION) return conflict({ error: 'La persona entró a otra empresa recién. Recargá y probá de nuevo.' });
      return serverError(insertError);
    }
  } else {
    // Mover es cambiar su única fila (user_id es único): no hay un momento sin empresa.
    const { data: moved, error: moveError } = await admin
      .from('company_members')
      .update({ company_id: id, role })
      .eq('user_id', user.id)
      .eq('company_id', current!.companyId)
      .select('user_id');
    if (moveError) return serverError(moveError);
    if (!moved || moved.length === 0) return conflict({ error: 'La persona cambió de empresa recién. Recargá y probá de nuevo.' });
    if (decision.deleteOldCompany) {
      // Vacía y sin proyectos (on delete restrict lo frena si apareciera uno).
      const { error: deleteError } = await admin.from('companies').delete().eq('id', current!.companyId);
      if (deleteError) console.error('[plataforma/miembros] no se pudo borrar la empresa vacía', current!.companyId, deleteError);
    }
  }

  // Si tenía una invitación pendiente a esta empresa, ya no hace falta.
  const { error: invitationError } = await admin
    .from('company_invitations')
    .update({ status: 'accepted' })
    .eq('company_id', id)
    .eq('email', email)
    .eq('status', 'pending');
  if (invitationError) console.error('[plataforma/miembros] no se pudo cerrar la invitación pendiente', email, invitationError);

  const link = `${siteUrl()}/admin/proyectos`;
  sendLater(
    user.email,
    `Te sumaron a ${companyName} en Atrium`,
    `<p>Te sumaron a <strong>${escapeHtml(companyName)}</strong> en Atrium como ${escapeHtml(COMPANY_ROLE_LABELS[role])}.</p>
    <p><a href="${link}">Ir a los proyectos</a></p>`
  );

  return NextResponse.json({ result: decision.kind === 'add' ? 'added' : 'moved' }, { status: 201 });
}

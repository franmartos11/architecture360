import 'server-only';
import { escapeHtml } from '@/lib/sanitize';
import { sendEmail } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';
import { COMPANY_ROLE_LABELS, type CompanyRole } from '@/lib/company-roles';

/** El mail de invitación a la empresa (al invitar y al reenviar). Tira si no se pudo mandar. */
export async function sendInvitationEmail({ companyName, email, role }: { companyName: string; email: string; role: CompanyRole }): Promise<void> {
  const link = `${siteUrl()}/admin/acceso`;
  const html = `<p>Te invitaron a sumarte a <strong>${escapeHtml(companyName)}</strong> en Atrium como ${escapeHtml(COMPANY_ROLE_LABELS[role])}.</p>
      <p><a href="${link}">Aceptar la invitación</a></p>
      <p>Entrá con este mismo mail (${escapeHtml(email)}); si todavía no tenés cuenta, creala con él.</p>`;
  await sendEmail({ to: email, subject: `Te invitaron a ${companyName} en Atrium`, html });
}

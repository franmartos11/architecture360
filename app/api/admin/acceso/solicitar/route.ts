import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { sanitizeText, escapeHtml } from '@/lib/sanitize';
import { sendEmail } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';
import { PLATFORM_ADMIN_EMAILS } from '@/lib/platform-admin';

const ALREADY_IN_COMPANY = 'Ya pertenecés a una empresa.';
const UNIQUE_VIOLATION = '23505';

const bodySchema = z.object({
  companyName: z.string().transform((v) => sanitizeText(v, 120)).pipe(z.string().min(1, 'Poné el nombre de tu empresa')),
  note: z.string().max(1000, 'La nota es muy larga (máximo 1000 caracteres)').optional(),
});

// Pide acceso para una empresa nueva: queda `pending` hasta que el admin
// global la apruebe, y quien la pide es su administrador.
export async function POST(request: Request) {
  const user = await getRequestUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const { companyName } = parsed.data;
  const note = sanitizeText(parsed.data.note ?? '', 1000);

  const limited = await rateLimitOrRespond({ key: `acceso-solicitar:user:${user.id}`, windowSeconds: 3600, max: 3 });
  if (limited) return limited;

  // Las tablas de empresa no tienen políticas de escritura: todo va con service role.
  const admin = createAdminClient();

  const { data: existing, error: existingError } = await admin
    .from('company_members')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (existingError) return serverError(existingError);
  if (existing) return NextResponse.json({ error: ALREADY_IN_COMPANY }, { status: 409 });

  const { data: company, error: companyError } = await admin
    .from('companies')
    .insert({ name: companyName, status: 'pending', requested_by: user.id, request_note: note || null })
    .select('id')
    .single();
  if (companyError || !company) return serverError(companyError);

  const { error: memberError } = await admin
    .from('company_members')
    .insert({ company_id: company.id, user_id: user.id, role: 'administrador' });
  if (memberError) {
    // No dejar una empresa huérfana, sea carrera o error cualquiera.
    const { error: cleanupError } = await admin.from('companies').delete().eq('id', company.id);
    if (cleanupError) console.error('[acceso/solicitar] no se pudo borrar la empresa huérfana', company.id, cleanupError);
    if (memberError.code === UNIQUE_VIOLATION) return NextResponse.json({ error: ALREADY_IN_COMPANY }, { status: 409 });
    return serverError(memberError);
  }

  after(async () => {
    const link = `${siteUrl()}/admin/plataforma`;
    const html = `<p>La empresa <strong>${escapeHtml(companyName)}</strong> pidió acceso a Atrium (${escapeHtml(user.email ?? 'sin mail')}).</p>
      ${note ? `<p>${escapeHtml(note)}</p>` : ''}
      <p><a href="${link}">Revisar en el panel de plataforma</a></p>`;
    await Promise.all(
      PLATFORM_ADMIN_EMAILS.map((to) =>
        sendEmail({ to, subject: `Nueva empresa pidió acceso: ${companyName}`, html }).catch((err) =>
          console.error('[acceso/solicitar] no se pudo avisar al admin', to, err)
        )
      )
    );
  });

  return NextResponse.json({ companyId: company.id }, { status: 201 });
}

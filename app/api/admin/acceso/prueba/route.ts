import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { sanitizeText } from '@/lib/sanitize';
import { generateTrialCode, TRIAL_CODE_MINUTES } from '@/lib/trial';
import { getVerifierNumber, trialWaLink } from '@/lib/trial-whatsapp';

const UNIQUE_VIOLATION = '23505';
const MAX_CODE_TRIES = 5;

const bodySchema = z.object({
  companyName: z.string().transform((v) => sanitizeText(v, 120)).pipe(z.string().min(1, 'Poné el nombre de tu empresa')),
  contactName: z.string().transform((v) => sanitizeText(v, 80)).pipe(z.string().min(1, 'Poné tu nombre')),
});

type Admin = ReturnType<typeof createAdminClient>;
type RequestUser = NonNullable<Awaited<ReturnType<typeof getRequestUser>>>;

/** null si puede empezar (o seguir armando) una prueba: sin empresa y sin invitaciones pendientes. */
async function trialBlocker(admin: Admin, user: RequestUser): Promise<NextResponse | null> {
  const { data: member, error: memberError } = await admin
    .from('company_members')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (memberError) return serverError(memberError);
  if (member) return NextResponse.json({ error: 'Ya pertenecés a una empresa.' }, { status: 409 });

  // Mismo criterio que GET /api/admin/acceso: solo con el mail confirmado.
  const email = user.email_confirmed_at ? user.email?.trim().toLowerCase() : undefined;
  if (email) {
    const { data: invitations, error: invError } = await admin
      .from('company_invitations')
      .select('id')
      .eq('email', email)
      .eq('status', 'pending');
    if (invError) return serverError(invError);
    if ((invitations ?? []).length > 0) {
      return NextResponse.json({ error: 'Tenés una invitación pendiente: aceptala en vez de empezar una prueba.' }, { status: 409 });
    }
  }
  return null;
}

// Empieza la prueba de 30 días: da un código para mandar por WhatsApp. La
// empresa se crea cuando el bot recibe el código, no acá.
export async function POST(request: Request) {
  const user = await getRequestUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const { companyName, contactName } = parsed.data;

  const limited = await rateLimitOrRespond({ key: `acceso-prueba:user:${user.id}`, windowSeconds: 3600, max: 5 });
  if (limited) return limited;

  const admin = createAdminClient();
  const blocked = await trialBlocker(admin, user);
  if (blocked) return blocked;

  const numero = await getVerifierNumber(admin);
  if (!numero) return NextResponse.json({ error: 'La verificación por WhatsApp no está disponible.' }, { status: 503 });

  // Un solo código vivo por usuario.
  const { error: deleteError } = await admin.from('trial_codes').delete().eq('user_id', user.id).is('used_at', null);
  if (deleteError) return serverError(deleteError);

  const expiresAt = new Date(Date.now() + TRIAL_CODE_MINUTES * 60_000).toISOString();
  for (let i = 0; i < MAX_CODE_TRIES; i++) {
    const code = generateTrialCode();
    const { error } = await admin
      .from('trial_codes')
      .insert({ user_id: user.id, code, company_name: companyName, contact_name: contactName, expires_at: expiresAt });
    if (!error) return NextResponse.json({ code, expiresAt, waLink: trialWaLink(numero, code) }, { status: 201 });
    if (error.code !== UNIQUE_VIOLATION) return serverError(error);
  }
  return serverError(new Error('No se pudo generar un código único'));
}

// "Cambiar el nombre" con un código vigente: actualiza los nombres de ese
// código (la empresa se crea con ellos al verificar) sin dar uno nuevo.
export async function PATCH(request: Request) {
  const user = await getRequestUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const { companyName, contactName } = parsed.data;

  const admin = createAdminClient();
  const blocked = await trialBlocker(admin, user);
  if (blocked) return blocked;

  const { data, error } = await admin
    .from('trial_codes')
    .update({ company_name: companyName, contact_name: contactName })
    .eq('user_id', user.id)
    .is('used_at', null)
    .gt('expires_at', new Date().toISOString())
    .select('id');
  if (error) return serverError(error);
  if (!data || data.length === 0) return NextResponse.json({ error: 'El código venció. Pedí otro.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

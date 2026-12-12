import { NextResponse } from 'next/server';
import { requireCompanyAdmin } from '@/lib/company/server';
import { notCompanyAdmin } from '@/lib/company/responses';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';
import { uuidSchema } from '@/lib/api-validate';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { sendInvitationEmail } from '@/lib/company/invitation-email';
import { isCompanyRole } from '@/lib/company-roles';
import { faltaColumna } from '@/lib/company/reparto';

// Reenvía el mail de una invitación pendiente de la propia empresa (por si no
// le llegó o lo perdió). Comparte el límite de mails con invitar. A diferencia
// de invitar, espera el envío: si falla, quien reenvía se entera. Anota cuándo
// (last_sent_at, para "Reenviada hace X") y lo devuelve; si no se pudo anotar,
// el mail ya salió: lastSentAt null y el error al log.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();

  const { id } = await params;
  const notFound = () => NextResponse.json({ error: 'Invitación no encontrada' }, { status: 404 });
  if (!uuidSchema.safeParse(id).success) return notFound();

  const { data, error } = await createAdminClient()
    .from('company_invitations')
    .select('id, email, role')
    .eq('id', id)
    .eq('company_id', mine.company.id)
    .eq('status', 'pending')
    .maybeSingle();
  if (error) return serverError(error);
  if (!data || !isCompanyRole(data.role)) return notFound();

  const limited = await rateLimitOrRespond({ key: `empresa-invitar:user:${mine.user.id}`, windowSeconds: 3600, max: 20 });
  if (limited) return limited;

  try {
    await sendInvitationEmail({ companyName: mine.company.name, email: data.email as string, role: data.role });
  } catch (e) {
    return serverError(e, 'No se pudo mandar el mail. Probá de nuevo en un rato.');
  }
  const lastSentAt = new Date().toISOString();
  const { error: e } = await createAdminClient().from('company_invitations').update({ last_sent_at: lastSentAt }).eq('id', id);
  if (e && !faltaColumna(e)) console.error('[invitaciones] no se pudo anotar el reenvío', e);
  return NextResponse.json({ ok: true, lastSentAt: e ? null : lastSentAt });
}

// Cambia el rol de una invitación pendiente de la propia empresa (sin revocarla
// e invitar de nuevo). Al aceptar vale el rol de la invitación; el mail que ya
// salió nombra el anterior, pero no se reenvía solo: la pantalla lo ofrece.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();

  const { id } = await params;
  const notFound = () => NextResponse.json({ error: 'Invitación no encontrada' }, { status: 404 });
  if (!uuidSchema.safeParse(id).success) return notFound();

  const body = await request.json().catch(() => null) as { role?: unknown } | null;
  const role = body?.role;
  if (typeof role !== 'string' || !isCompanyRole(role)) return NextResponse.json({ error: 'Rol inválido' }, { status: 400 });

  const { data, error } = await createAdminClient()
    .from('company_invitations')
    .update({ role })
    .eq('id', id)
    .eq('company_id', mine.company.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return notFound();

  return NextResponse.json({ ok: true });
}

// Revoca una invitación pendiente de la propia empresa.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();

  const { id } = await params;
  const notFound = () => NextResponse.json({ error: 'Invitación no encontrada' }, { status: 404 });
  if (!uuidSchema.safeParse(id).success) return notFound();

  const { data, error } = await createAdminClient()
    .from('company_invitations')
    .update({ status: 'revoked' })
    .eq('id', id)
    .eq('company_id', mine.company.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();
  if (error) return serverError(error);
  if (!data) return notFound();

  return NextResponse.json({ ok: true });
}

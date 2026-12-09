import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';
import { uuidSchema } from '@/lib/api-validate';
import { isCompanyRole } from '@/lib/company-roles';

const ALREADY_IN_OTHER_COMPANY =
  'Ya pertenecés a otra empresa. Para sumarte a esta, primero tienen que sacarte de la actual.';
const UNIQUE_VIOLATION = '23505';
const NOT_FOUND = () => NextResponse.json({ error: 'Invitación no encontrada' }, { status: 404 });

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  // Sin mail confirmado no hay forma de saber que la invitación es de esta persona.
  if (!user.email_confirmed_at) {
    return NextResponse.json({ error: 'Confirmá tu mail antes de aceptar la invitación.' }, { status: 403 });
  }

  const { id } = await params;
  const email = user.email?.trim().toLowerCase();
  if (!email || !uuidSchema.safeParse(id).success) return NOT_FOUND();

  // Service role: las tablas de empresa no tienen políticas de escritura.
  const admin = createAdminClient();

  const { data: invitation, error } = await admin
    .from('company_invitations')
    .select('id, company_id, role, email')
    .eq('id', id)
    .eq('status', 'pending')
    .maybeSingle();
  if (error) return serverError(error);
  // El mail se guarda en minúsculas; se compara igual contra el de la sesión.
  if (!invitation || invitation.email !== email || !isCompanyRole(invitation.role)) return NOT_FOUND();

  const { data: existing, error: existingError } = await admin
    .from('company_members')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (existingError) return serverError(existingError);
  if (existing) return NextResponse.json({ error: ALREADY_IN_OTHER_COMPANY }, { status: 409 });

  const { error: insertError } = await admin
    .from('company_members')
    .insert({ company_id: invitation.company_id, user_id: user.id, role: invitation.role });
  if (insertError) {
    // Carrera con el chequeo de arriba: la invitación queda pendiente.
    if (insertError.code === UNIQUE_VIOLATION) return NextResponse.json({ error: ALREADY_IN_OTHER_COMPANY }, { status: 409 });
    return serverError(insertError);
  }

  const { error: updateError } = await admin.from('company_invitations').update({ status: 'accepted' }).eq('id', invitation.id);
  if (updateError) console.error('[acceso/aceptar] se sumó pero no se pudo marcar la invitación', invitation.id, updateError);

  return NextResponse.json({ ok: true });
}

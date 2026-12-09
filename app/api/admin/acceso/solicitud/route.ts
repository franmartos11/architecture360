import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';

const ALREADY_RESOLVED = 'Tu pedido ya fue resuelto.';

// Retirar un pedido de acceso: quien pidió acceso por error (por ejemplo,
// tenía una invitación) queda libre para aceptar otra. Solo si es el único
// miembro y la empresa sigue `pending`; borrar la empresa borra en cascada su
// fila de miembro y las invitaciones. Service role: las tablas de empresa no
// tienen políticas de escritura.
export async function DELETE() {
  const user = await getRequestUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const admin = createAdminClient();

  const { data: membership, error: membershipError } = await admin
    .from('company_members')
    .select('company_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (membershipError) return serverError(membershipError);
  if (!membership) return NextResponse.json({ error: 'No tenés un pedido de acceso.' }, { status: 404 });
  const companyId = membership.company_id as string;

  const { data: company, error: companyError } = await admin.from('companies').select('status').eq('id', companyId).maybeSingle();
  if (companyError) return serverError(companyError);
  if (company?.status !== 'pending') return NextResponse.json({ error: ALREADY_RESOLVED }, { status: 409 });

  const { data: members, error: membersError } = await admin.from('company_members').select('user_id').eq('company_id', companyId);
  if (membersError) return serverError(membersError);
  if ((members ?? []).some((m) => m.user_id !== user.id)) {
    return NextResponse.json({ error: 'Tu empresa ya tiene otros miembros: no se puede retirar el pedido.' }, { status: 409 });
  }

  // El filtro por status cubre la carrera con una aprobación en el medio.
  const { data: deleted, error: deleteError } = await admin
    .from('companies')
    .delete()
    .eq('id', companyId)
    .eq('status', 'pending')
    .select('id');
  if (deleteError) return serverError(deleteError);
  if (!deleted || deleted.length === 0) return NextResponse.json({ error: ALREADY_RESOLVED }, { status: 409 });

  return NextResponse.json({ ok: true });
}

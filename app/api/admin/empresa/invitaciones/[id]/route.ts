import { NextResponse } from 'next/server';
import { requireCompanyAdmin } from '@/lib/company/server';
import { notCompanyAdmin } from '@/lib/company/responses';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';
import { uuidSchema } from '@/lib/api-validate';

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

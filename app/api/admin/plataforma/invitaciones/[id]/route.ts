import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';

const notFound = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });

// El admin global cancela una invitación pendiente de cualquier empresa.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requirePlatformAdmin())) return notFound();

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return notFound();

  const { data, error } = await createAdminClient()
    .from('company_invitations')
    .update({ status: 'revoked' })
    .eq('id', id)
    .eq('status', 'pending')
    .select('id');
  if (error) return serverError(error);
  if (!data || data.length === 0) return notFound();

  return NextResponse.json({ ok: true });
}

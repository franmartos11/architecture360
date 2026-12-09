import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/supabase/require-admin';
import { createClient } from '@/lib/supabase/server';
import { serverError } from '@/lib/api-errors';
import { getMyCompany } from '@/lib/company/server';
import { companyOrLegacyOwnerFilter } from '@/lib/company-roles';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdminUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const { id } = await params;
  // Con empresa, lo de la empresa lo puede borrar cualquiera de sus miembros (la RLS decide), y también lo
  // propio de antes de migrar (sin company_id); sin empresa, lo propio.
  const company = (await getMyCompany())?.company ?? null;
  const supabase = await createClient();
  const base = supabase.from('saved_themes').delete().eq('id', id);
  const { error } = await (company ? base.or(companyOrLegacyOwnerFilter(company.id, user.id)) : base.eq('owner_id', user.id));
  if (error) return serverError(error);
  return NextResponse.json({ ok: true });
}

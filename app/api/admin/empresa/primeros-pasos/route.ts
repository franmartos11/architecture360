import { NextResponse } from 'next/server';
import { getWorkingCompany } from '@/lib/company/server';
import { notCompanyAdmin } from '@/lib/company/responses';
import { companyCanEdit } from '@/lib/trial';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';

// Ocultar la tarjeta de "Primeros pasos": lo hace un administrador de la empresa,
// una vez y para toda la empresa. En modo soporte no: la tarjeta es de la empresa.
export async function DELETE() {
  const working = await getWorkingCompany();
  if (!working) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const { company, support } = working;
  if (support) return NextResponse.json({ error: 'Estás en modo soporte: la tarjeta la oculta la empresa.' }, { status: 403 });
  if (!company || company.role !== 'administrador' || !companyCanEdit(company.status)) return notCompanyAdmin();

  const { error } = await createAdminClient()
    .from('companies')
    .update({ onboarding_hidden_at: new Date().toISOString() })
    .eq('id', company.id);
  if (error) return serverError(error);
  return NextResponse.json({ ok: true });
}

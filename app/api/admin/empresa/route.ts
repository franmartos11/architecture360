import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getMyCompany, requireCompanyAdmin } from '@/lib/company/server';
import { loadEmpresa } from '@/lib/company/empresa-data';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { notCompanyAdmin } from '@/lib/company/responses';
import { sanitizeText } from '@/lib/sanitize';

const patchSchema = z.object({
  name: z.string().transform((v) => sanitizeText(v, 120)).pipe(z.string().min(1, 'Poné el nombre de la empresa')),
});

// Ficha de la empresa para cualquier miembro: cupo, miembros con rol y, solo
// para administradores, las invitaciones pendientes. La página lo arma en el
// servidor con loadEmpresa; esta ruta queda para quien lo pida desde el cliente.
export async function GET() {
  const mine = await getMyCompany();
  if (!mine) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!mine.company) return NextResponse.json({ error: 'No tenés empresa' }, { status: 404 });
  try {
    return NextResponse.json(await loadEmpresa(mine.company));
  } catch (e) {
    return serverError(e);
  }
}

// Renombrar la empresa.
export async function PATCH(request: Request) {
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, patchSchema);
  if ('error' in parsed) return parsed.error;

  const { error } = await createAdminClient().from('companies').update({ name: parsed.data.name }).eq('id', mine.company.id);
  if (error) return serverError(error);
  return NextResponse.json({ ok: true, name: parsed.data.name });
}

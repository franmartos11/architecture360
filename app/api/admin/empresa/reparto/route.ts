import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireCompanyAdmin } from '@/lib/company/server';
import { notCompanyAdmin } from '@/lib/company/responses';
import { readJsonObject, validateJson, uuidSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { RepartoError, saveReparto } from '@/lib/company/reparto';

const bodySchema = z
  .object({
    activo: z.boolean().optional(),
    reciben: z.array(uuidSchema).max(200).optional(),
  })
  .refine((b) => b.activo !== undefined || b.reciben !== undefined, { message: 'Nada para cambiar.' });

// Reparto automático de consultas (solo administradores): { activo?, reciben? }.
// Devuelve cómo quedó ({ activo, reciben, siguiente }). La regla la aplica la
// base (trigger asignar_consulta_por_turno); ver lib/company/reparto.ts.
export async function PATCH(request: Request) {
  // El 403 va antes que la validación del body, para no filtrar nada a quien no es administrador.
  const mine = await requireCompanyAdmin();
  if (!mine) return notCompanyAdmin();
  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  try {
    return NextResponse.json(await saveReparto(mine.company.id, parsed.data));
  } catch (e) {
    if (e instanceof RepartoError) return NextResponse.json({ error: e.motivo }, { status: e.status });
    return serverError(e, 'No se pudo guardar el reparto.');
  }
}

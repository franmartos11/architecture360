import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, uuidSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { sanitizeText, sanitizeMultiline } from '@/lib/sanitize';

const bodySchema = z.object({
  contactName: z.string().transform((v) => sanitizeText(v, 120)),
  contactEmail: z.string().transform((v) => v.trim()).pipe(z.union([z.literal(''), z.email('Mail de contacto inválido').max(200)])),
  contactPhone: z.string().transform((v) => sanitizeText(v, 50)),
  notes: z.string().transform((v) => sanitizeMultiline(v, 4000)),
});

const notFound = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });

// Notas internas de una empresa: solo las ve el admin global (la tabla no tiene acceso desde el navegador).
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requirePlatformAdmin())) return notFound();

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return notFound();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;

  const admin = createAdminClient();
  const { data: company, error: findError } = await admin.from('companies').select('id').eq('id', id).maybeSingle();
  if (findError) return serverError(findError);
  if (!company) return notFound();

  const updatedAt = new Date().toISOString();
  const { error } = await admin.from('company_admin_notes').upsert(
    {
      company_id: id,
      contact_name: body.contactName || null,
      contact_email: body.contactEmail || null,
      contact_phone: body.contactPhone || null,
      notes: body.notes || null,
      updated_at: updatedAt,
    },
    { onConflict: 'company_id' },
  );
  if (error) return serverError(error);

  return NextResponse.json({
    adminNotes: {
      contactName: body.contactName,
      contactEmail: body.contactEmail,
      contactPhone: body.contactPhone,
      notes: body.notes,
      updatedAt,
    },
  });
}

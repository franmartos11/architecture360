import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson, uuidSchema } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { revalidateProjectById } from '@/lib/revalidate-project';

const bodySchema = z.object({ companyId: uuidSchema });

const notFound = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });

// El admin global pasa un proyecto a otra empresa. Va con service role porque el
// guardia de la base solo deja cambiar company_id cuando no hay auth.uid().
// Solo cambia projects.company_id (owner_id queda igual); se permite aunque la
// empresa de destino quede por encima de su cupo.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requirePlatformAdmin())) return notFound();

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return notFound();

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, bodySchema);
  if ('error' in parsed) return parsed.error;
  const { companyId } = parsed.data;

  const admin = createAdminClient();
  const { data: project, error: projectError } = await admin.from('projects').select('id, company_id').eq('id', id).maybeSingle();
  if (projectError) return serverError(projectError);
  if (!project) return notFound();

  const { data: company, error: companyError } = await admin.from('companies').select('id, name, status, max_projects').eq('id', companyId).maybeSingle();
  if (companyError) return serverError(companyError);
  if (!company) return notFound();

  if (company.status === 'blocked') {
    return NextResponse.json({ error: 'No se puede pasar un proyecto a una empresa bloqueada.' }, { status: 409 });
  }
  if (project.company_id === companyId) {
    return NextResponse.json({ error: 'El proyecto ya es de esa empresa.' }, { status: 409 });
  }

  const { error: updateError } = await admin.from('projects').update({ company_id: companyId }).eq('id', id);
  if (updateError) return serverError(updateError);

  after(() => revalidateProjectById(id));

  const { count, error: countError } = await admin.from('projects').select('id', { count: 'exact', head: true }).eq('company_id', companyId);
  if (countError) {
    // El cambio ya quedó hecho: no se informa como falla, solo falta el número.
    console.error('[plataforma/mover] no se pudo contar los proyectos de destino', id, countError);
  }

  return NextResponse.json({
    companyId,
    companyName: company.name as string,
    projectCount: countError ? null : (count ?? 0),
    maxProjects: company.max_projects as number,
  });
}

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isValidEnum } from '@/lib/validate';
import { PROJECT_STRUCTURES, PROJECT_SALE_MODES, DEFAULT_PROJECT_TYPE, DEFAULT_SALE_MODE, isValidTypeCombo, getProjectTypeConfig } from '@/lib/project-types';
import { slugify, ensureUniqueSlug } from '@/lib/slug';
import { sanitizeText } from '@/lib/sanitize';
import { provisionSingleUnitStructure } from '@/lib/provision-structure';
import { getWorkingCompany, mapQuotaError } from '@/lib/company/server';
import { serverError } from '@/lib/api-errors';
import { loadProjects } from '@/lib/company/projects-data';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { projectCreateSchema } from '@/lib/content-schemas';
import { getClaimsUser } from '@/lib/supabase/claims';

const PROJECT_TYPE_KEYS = Object.keys(PROJECT_STRUCTURES) as (keyof typeof PROJECT_STRUCTURES)[];
const SALE_MODE_KEYS = Object.keys(PROJECT_SALE_MODES) as (keyof typeof PROJECT_SALE_MODES)[];

// GET  → los proyectos de la empresa de la cuenta logueada, cada uno con el
//        rol que le da su rol en la empresa, para "Mis proyectos", más cuál
//        está activo — para poder marcarlo en la grilla y no hacer que el
//        usuario adivine en cuál está parado. Suma los datos de cupo de la empresa.
//        La lógica está en loadProjects, que también usa la página de Proyectos.
// POST → crea un proyecto nuevo en la empresa (solo un administrador).
export async function GET() {
  const supabase = await createClient();
  const user = await getClaimsUser(supabase);
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  try {
    return NextResponse.json(await loadProjects(supabase));
  } catch (e) {
    return serverError(e);
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const user = await getClaimsUser(supabase);
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const mine = await getWorkingCompany();
  if (mine?.support) return NextResponse.json({ error: 'Estás en modo soporte: en otra empresa no se crean ni duplican proyectos. Salí del modo soporte para hacerlo en la tuya.' }, { status: 403 });
  const company = mine?.company ?? null;
  if (!company || company.role !== 'administrador') {
    return NextResponse.json({ error: 'Solo un administrador de tu empresa puede crear proyectos.' }, { status: 403 });
  }

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, projectCreateSchema);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const name = sanitizeText(body.name, 150);
  if (!name) {
    return NextResponse.json({ error: 'Falta name' }, { status: 400 });
  }
  if (body.projectType !== undefined && !isValidEnum(body.projectType, PROJECT_TYPE_KEYS)) {
    return NextResponse.json({ error: `projectType debe ser uno de: ${PROJECT_TYPE_KEYS.join(', ')}` }, { status: 400 });
  }
  if (body.saleMode !== undefined && !isValidEnum(body.saleMode, SALE_MODE_KEYS)) {
    return NextResponse.json({ error: `saleMode debe ser uno de: ${SALE_MODE_KEYS.join(', ')}` }, { status: 400 });
  }
  const projectType = body.projectType ?? DEFAULT_PROJECT_TYPE;
  const saleMode = body.saleMode ?? DEFAULT_SALE_MODE;
  if (!isValidTypeCombo(projectType, saleMode)) {
    return NextResponse.json({ error: `La forma "${projectType}" no admite el propósito "${saleMode}".` }, { status: 400 });
  }

  // El slug se genera solo a partir del nombre — el admin nunca lo escribe
  // ni puede pisarlo con uno repetido (ver lib/slug.ts).
  const slug = await ensureUniqueSlug(supabase, { table: 'projects', column: 'slug', base: slugify(name) });

  const { data, error } = await supabase
    .from('projects')
    .insert({
      slug,
      name,
      owner_id: user.id,
      company_id: company.id,
      project_type: projectType,
      sale_mode: saleMode,
      // Un proyecto vacío no debe quedar visible hasta que el admin lo publique.
      // La columna sigue con default true para no tocar los proyectos viejos.
      published: false,
    })
    .select('id, slug, name, project_type, sale_mode, published')
    .single();

  if (error) {
    const quota = mapQuotaError(error, company.maxProjects);
    if (quota) return quota;
    if (error.code === '23505') return NextResponse.json({ error: 'Ese slug ya está en uso.' }, { status: 409 });
    return serverError(error);
  }

  // Formas "de una sola cosa" (casa): la casa ES el proyecto, así que se
  // arma sola acá mismo con el nombre del proyecto — el usuario no pasa
  // por un paso de "crear la casa". Si algo falla, el proyecto igual queda
  // creado y el wizard la provisiona como red de seguridad.
  if (!getProjectTypeConfig(projectType, saleMode).hasUnitStep) {
    try {
      await provisionSingleUnitStructure(supabase, { projectId: data.id, name });
    } catch (e) {
      console.error('No se pudo auto-provisionar la casa del proyecto', data.id, e);
    }
  }

  return NextResponse.json(data, { status: 201 });
}

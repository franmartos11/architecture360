import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { serverError } from '@/lib/api-errors';
import { loadProjectForTranslation } from '@/data/project-repository';
import { readFinancingPlans } from '@/lib/financing-server';
import { extraerPlanes, extraerTraducibles, huella, type Campo } from '@/lib/i18n/contenido/campos';
import { armarListado } from '@/lib/i18n/contenido/listado';
import { borrarClaves, guardarFilas, leerFilas } from '@/lib/i18n/contenido/repo';

// Pantalla "Traducciones" del panel: ver y corregir el contenido en inglés.
// Editor en adelante (como el resto del contenido); la RLS de
// content_translations pide lo mismo.
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)

const LOCALE = 'en' as const;

async function camposDelProyecto(supabase: SupabaseClient, projectId: string): Promise<{ campos: Campo[]; activo: boolean } | null> {
  const [project, planes] = await Promise.all([
    loadProjectForTranslation(supabase, projectId),
    readFinancingPlans(supabase, projectId),
  ]);
  if (!project) return null;
  return { campos: [...extraerTraducibles(project), ...extraerPlanes(planes)], activo: project.locales.includes(LOCALE) };
}

export async function GET(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
  const access = await requireProjectAccess(projectId);
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  try {
    const [datos, filas] = await Promise.all([
      camposDelProyecto(access.supabase, projectId),
      leerFilas(access.supabase, projectId, LOCALE),
    ]);
    if (!datos) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
    const items = armarListado(datos.campos, filas);
    return NextResponse.json({
      activo: datos.activo,
      items,
      resumen: { total: items.length, pendientes: items.filter(i => i.estado !== 'ok').length },
    });
  } catch (e) {
    return serverError(e);
  }
}

const Correccion = z.object({ clave: z.string().min(1).max(300), texto: z.string().max(20000) });

export async function PATCH(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
  // revalidate: la corrección se ve en /en al guardar.
  const access = await requireProjectAccess(projectId, { revalidate: true });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const parsed = Correccion.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 });
  const { clave, texto } = parsed.data;

  try {
    const datos = await camposDelProyecto(access.supabase, projectId);
    const campo = datos?.campos.find(c => c.clave === clave);
    if (!campo) return NextResponse.json({ error: 'Ese texto ya no existe.' }, { status: 404 });

    // Vaciar el inglés: vuelve a "sin traducir" (la próxima corrida lo traduce).
    if (!texto.trim()) {
      await borrarClaves(access.supabase, projectId, LOCALE, [clave]);
      return NextResponse.json(armarListado([campo], [])[0]);
    }
    const fila = { clave, fuente: campo.texto, fuente_hash: huella(campo.texto), texto, editada: true, revisar: false };
    await guardarFilas(access.supabase, projectId, LOCALE, [fila]);
    return NextResponse.json(armarListado([campo], [fila])[0]);
  } catch (e) {
    return serverError(e);
  }
}

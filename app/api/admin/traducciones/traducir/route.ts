import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { parseLocales } from '@/lib/i18n/project-locales';
import { traducirProyecto } from '@/lib/i18n/contenido/ejecutar';

// "Traducir ahora" / "Volver a traducir" del panel. Gasta llamadas a la IA:
// administrador en adelante. Corre en el pedido (el panel espera el resumen).
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)
export const maxDuration = 300;

const Pedido = z.object({ claves: z.array(z.string().min(1).max(300)).max(500).optional() });

export async function POST(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
  const access = await requireProjectAccess(projectId, { minRole: 'administrador' });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const parsed = Pedido.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 });

  const { data } = await access.supabase.from('projects').select('locales').eq('id', projectId).maybeSingle();
  if (!parseLocales((data as { locales?: unknown } | null)?.locales).includes('en')) {
    return NextResponse.json({ error: 'Activá el sitio en inglés primero.' }, { status: 409 });
  }

  const resumen = await traducirProyecto(projectId, { modo: 'panel', reTraducir: parsed.data.claves });
  if (resumen.estado === 'ocupado') return NextResponse.json({ error: 'Ya hay una traducción en curso. Probá en un rato.' }, { status: 409 });
  if (resumen.estado === 'sin-proyecto') return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
  if (resumen.estado === 'error') return NextResponse.json({ error: 'No se pudo traducir. Probá de nuevo.' }, { status: 500 });
  return NextResponse.json(resumen);
}

import { NextResponse } from 'next/server';
import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { loadProjectForTranslation } from '@/data/project-repository';
import { buildProjectTour, toAdminChapter } from '@/lib/project-tour';

// Los capítulos del recorrido completo tal como los arma el sitio (ocultos
// incluidos), para la sección "Recorrido del proyecto" del admin. Los ajustes
// se guardan con PATCH /api/admin/project { projectTourSettings }.
export async function GET(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  const access = await requireProjectAccess(projectId);
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const project = await loadProjectForTranslation(access.supabase, projectId);
  if (!project) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  return NextResponse.json({
    settings: project.projectTourSettings ?? null,
    chapters: buildProjectTour(project).map(toAdminChapter),
  });
}

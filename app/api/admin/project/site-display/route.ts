import { NextResponse } from 'next/server';
import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { loadProjectForTranslation } from '@/data/project-repository';
import { combinedPlanStatus, resolveSiteDisplay } from '@/lib/site-display';
import { getProjectTypeConfig } from '@/lib/project-types';
import { unitDotFor } from '@/lib/floor-explorer';

// Lo que necesita la tarjeta "Cómo se muestra el sitio" de Configuración: lo
// guardado, lo que resuelve el sitio y el estado del plano conjunto. Los
// cambios se guardan con PATCH /api/admin/project { siteDisplay }.
export async function GET(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  const access = await requireProjectAccess(projectId);
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const project = await loadProjectForTranslation(access.supabase, projectId);
  if (!project) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  const resolved = resolveSiteDisplay(project);
  const status = combinedPlanStatus(project);
  const buildingName = (id: string) => project.buildings.find(b => b.id === id)?.name ?? '';

  const body = {
    siteDisplay: project.siteDisplay ?? null,
    resolved,
    status: {
      offered: status.offered,
      missingImage: status.missingImage,
      unplaced: status.unplaced.map(u => ({ dbId: u.dbId, code: u.id, buildingName: buildingName(u.buildingId) })),
    },
    buildingLabel: getProjectTypeConfig(project.projectType, project.saleMode).buildingLabel,
    hasPlan: resolved.plansBuildingId !== null,
  };
  // La tarjeta de Configuración no necesita las unidades ni las imágenes: solo el editor del plano conjunto.
  if (new URL(request.url).searchParams.get('editor') !== '1') return NextResponse.json(body);

  const floorOf = (floorId: string) => project.buildings.flatMap(b => b.floors ?? []).find(f => f.id === floorId);
  const units = project.units.map(u => {
    const dot = unitDotFor(floorOf(u.floorId)?.unitDots ?? [], u);
    return {
      dbId: u.dbId,
      code: u.id,
      buildingId: u.buildingId,
      buildingName: buildingName(u.buildingId),
      polygon: u.polygon,
      dot: dot ? { x: dot.x, y: dot.y } : undefined,
    };
  });
  // Imágenes para elegir como plano conjunto: el plano de cada dúplex y las vistas aéreas.
  const sourceImages: { url: string; label: string; buildingId?: string }[] = [];
  for (const b of project.buildings) {
    const url = (b.floors ?? []).find(f => f.planImage)?.planImage;
    if (url) sourceImages.push({ url, label: b.name, buildingId: b.id });
  }
  for (const a of project.aerialSlides ?? []) {
    if (a.imageUrl) sourceImages.push({ url: a.imageUrl, label: a.label });
  }

  return NextResponse.json({ ...body, units, sourceImages });
}

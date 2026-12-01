'use client';

import TraduccionesPanel from '@/components/admin/traducciones/TraduccionesPanel';
import { useActiveProjectId } from '@/lib/active-project-context';
import { useProjectRole } from '@/lib/project-role-context';
import { hasRole } from '@/lib/project-roles';

// Traducciones del contenido al inglés (multi-idioma, etapa 2). Se llega desde
// "Sitio en inglés" en Configuración; vive bajo /admin/sitio para que el menú
// marque "Sitio web".
export default function TraduccionesPage() {
  const projectId = useActiveProjectId();
  const role = useProjectRole();
  if (!projectId) return null;
  return <TraduccionesPanel key={projectId} projectId={projectId} puedeTraducir={hasRole(role, 'administrador')} />;
}

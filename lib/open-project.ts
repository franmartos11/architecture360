// Entra a un proyecto (misma cookie que /admin/proyectos) y va a la pantalla
// pedida. Cliente. Tira Error si no se pudo activar el proyecto.
export async function openProject(projectId: string, href: string): Promise<void> {
  const res = await fetch('/api/admin/active-project', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId }),
  });
  if (!res.ok) throw new Error(String(res.status));
  window.location.assign(href); // recarga: las rutas API leen la cookie nueva
}

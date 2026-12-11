import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getClaimsUser } from '@/lib/supabase/claims';
import { loadProjects } from '@/lib/company/projects-data';
import ProyectosView, { type ProyectosInitial } from './ProyectosView';
import { requestTime } from '@/lib/request-time';

// Mis proyectos, armado en el servidor: llega con su lista, sin pedirla de nuevo
// al hidratar. Sin sesión va al login (como la ruta, que responde 401).
export default async function ProyectosPage() {
  const supabase = await createClient();
  const user = await getClaimsUser(supabase);
  if (!user) redirect('/admin/login');

  let initial: ProyectosInitial | null = null;
  let error: string | null = null;
  try {
    initial = (await loadProjects(supabase)) as ProyectosInitial;
  } catch (e) {
    console.error('[proyectos]', e);
    error = 'No se pudieron cargar tus proyectos.';
  }

  return <ProyectosView initial={initial} initialError={error} renderedAt={requestTime()} />;
}

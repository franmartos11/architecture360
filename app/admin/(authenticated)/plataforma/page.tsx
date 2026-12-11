import { redirect } from 'next/navigation';
import { requirePlatformAdmin } from '@/lib/company/server';
import { getRequestUser } from '@/lib/supabase/auth';
import Resumen from './_components/Resumen';
import { loadPlatformInitial } from './_lib/load-initial';
import { requestTime } from '@/lib/request-time';

// Resumen de Plataforma armado en el servidor: llega con sus datos, sin pedirlos
// de nuevo al hidratar. Solo el admin global (como las APIs de /api/admin/plataforma).
export default async function PlataformaPage() {
  const user = await requirePlatformAdmin();
  if (!user) redirect((await getRequestUser()) ? '/admin/acceso' : '/admin/login');
  return <Resumen initial={await loadPlatformInitial(user, false)} renderedAt={requestTime()} />;
}

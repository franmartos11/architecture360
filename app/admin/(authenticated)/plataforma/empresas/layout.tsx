import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { requirePlatformAdmin } from '@/lib/company/server';
import { getRequestUser } from '@/lib/supabase/auth';
import EmpresasShell from '../_components/EmpresasShell';
import { loadPlatformInitial } from '../_lib/load-initial';
import { requestTime } from '@/lib/request-time';

// La lista se carga una sola vez acá, en el layout: al pasar de una empresa a
// otra el layout no se vuelve a armar y no hay nada que pedir de nuevo.
// useSearchParams (filtros de la lista) pide un Suspense.
export default async function EmpresasLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePlatformAdmin();
  if (!user) redirect((await getRequestUser()) ? '/admin/acceso' : '/admin/login');
  const initial = await loadPlatformInitial(user, true);
  return (
    <Suspense fallback={<p className="m-0 text-sm text-gray-600">Cargando…</p>}>
      <EmpresasShell initial={initial} renderedAt={requestTime()}>{children}</EmpresasShell>
    </Suspense>
  );
}

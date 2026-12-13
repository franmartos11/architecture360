'use client';

import AdminErrorState from '@/components/app/AdminErrorState';

// Error en el panel por encima de los grupos (layout de empresa, proyecto o plataforma, Acceso, Portfolio): queda la barra de arriba.
export default function Error({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  return <AdminErrorState error={error} retry={unstable_retry} standalone />;
}

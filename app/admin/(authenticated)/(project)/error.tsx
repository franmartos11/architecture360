'use client';

import AdminErrorState from '@/components/app/AdminErrorState';

// Error en una sección de un proyecto (Carga, Estilo, Unidades...): queda el menú del proyecto.
export default function Error({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  return <AdminErrorState error={error} retry={unstable_retry} />;
}

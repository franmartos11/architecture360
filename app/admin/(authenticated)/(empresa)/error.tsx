'use client';

import AdminErrorState from '@/components/app/AdminErrorState';

// Error en una sección de la empresa (Tablero, Proyectos, Consultas...): queda el menú lateral.
export default function Error({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  return <AdminErrorState error={error} retry={unstable_retry} />;
}

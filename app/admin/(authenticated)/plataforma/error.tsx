'use client';

import AdminErrorState from '@/components/app/AdminErrorState';

// Error en el panel de plataforma: queda su menú lateral y el botón vuelve al inicio de plataforma.
export default function Error({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  return <AdminErrorState error={error} retry={unstable_retry} backHref="/admin/plataforma" backLabel="Ir a Plataforma" />;
}

'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import AtriumErrorScreen, { errorButtonPrimary, errorButtonSecondary } from '@/components/errors/AtriumErrorScreen';

// Error inesperado en el sitio de Atrium (landing, login, red social). El
// panel y el sitio de cada proyecto tienen el suyo más cerca, que conserva
// su barra y su tema. "Reintentar" usa unstable_retry, que vuelve a pedir
// los datos al servidor (reset solo redibujaba lo que ya había fallado).
export default function Error({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <AtriumErrorScreen
      code="500"
      eyebrow="Algo salió mal"
      title="No pudimos cargar esta página"
      text="Suele ser un problema momentáneo de nuestro lado. Probá de nuevo en unos segundos; si sigue pasando, escribinos."
      detail={error.digest && <>Código de error: <span className="font-mono">{error.digest}</span></>}
    >
      <button type="button" onClick={() => unstable_retry()} className={errorButtonPrimary}>Reintentar</button>
      <Link href="/" className={errorButtonSecondary}>Volver al inicio</Link>
    </AtriumErrorScreen>
  );
}

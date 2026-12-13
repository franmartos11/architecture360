import Link from 'next/link';
import type { Metadata } from 'next';
import AtriumErrorScreen, { errorButtonPrimary, errorButtonSecondary } from '@/components/errors/AtriumErrorScreen';

export const metadata: Metadata = {
  title: 'Página no encontrada | Atrium',
  robots: { index: false, follow: false },
};

// 404 de todo lo que no es el sitio de un proyecto (ese tiene el suyo en
// app/proyecto/not-found.tsx): una dirección mal escrita, un link viejo, un
// portfolio o un BIM que ya no existe. Antes caía en la página genérica de
// Next, en inglés y sin salida.
export default function NotFound() {
  return (
    <AtriumErrorScreen
      code="404"
      eyebrow="Página no encontrada"
      title="Esta página no existe"
      text="Puede que el link esté mal escrito o que la página se haya movido. Revisá la dirección o seguí desde el inicio."
    >
      <Link href="/" className={errorButtonPrimary}>Ir al inicio</Link>
      <Link href="/admin/proyectos" className={errorButtonSecondary}>Ir a mi panel</Link>
    </AtriumErrorScreen>
  );
}

'use client';

import dynamic from 'next/dynamic';
import type { ProjectTourProps } from './ProjectTour';
import TourLoading from './TourLoading';

// Sin esto, hasta que llega el código del recorrido se ve la página vacía
// (clara): mejor el fondo del visor con el "Cargando 360°…" de vidrio.
const ProjectTour = dynamic(() => import('./ProjectTour'), {
  ssr: false,
  loading: () => <TourLoading className="relative w-full h-[calc(100dvh-4rem)]" />,
});

export default function ProjectTourWrapper(props: ProjectTourProps) {
  // El estilo envuelve también la carga, así la pastilla de "Cargando 360°…"
  // ya sale con los colores que va a tener el recorrido.
  return (
    <div className="contents" data-tour-look={props.embed ? undefined : props.look ?? 'glass'}>
      <ProjectTour {...props} />
    </div>
  );
}

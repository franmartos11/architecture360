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
  return <ProjectTour {...props} />;
}

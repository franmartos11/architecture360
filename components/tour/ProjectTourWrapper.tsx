'use client';

import dynamic from 'next/dynamic';
import type { ProjectTourProps } from './ProjectTour';

const ProjectTour = dynamic(() => import('./ProjectTour'), { ssr: false });

export default function ProjectTourWrapper(props: ProjectTourProps) {
  return <ProjectTour {...props} />;
}

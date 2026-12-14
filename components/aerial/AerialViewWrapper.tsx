'use client';

import dynamic from 'next/dynamic';
import type { Project } from '@/types';

const AerialView = dynamic(() => import('./AerialView'), { ssr: false });

export default function AerialViewWrapper({ project, unitsHref }: { project: Project; unitsHref?: string }) {
  return <AerialView project={project} unitsHref={unitsHref} />;
}

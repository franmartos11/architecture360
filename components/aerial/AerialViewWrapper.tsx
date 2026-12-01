'use client';

import dynamic from 'next/dynamic';
import type { AerialProject } from '@/lib/project-dto';

// Sin ssr:false (como UnitViewerWrapper): AerialView es seguro en el servidor
// (window solo en efectos; useIsMobile tiene valor de servidor). Con ssr:false
// la página salía vacía y la foto aérea —el LCP de /masterplan— empezaba a
// bajar recién después del JS. dynamic() queda por el code-splitting.
const AerialView = dynamic(() => import('./AerialView'));

export default function AerialViewWrapper({ project }: { project: AerialProject }) {
  return <AerialView project={project} />;
}

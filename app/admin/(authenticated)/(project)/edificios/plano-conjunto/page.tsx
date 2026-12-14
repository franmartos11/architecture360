'use client';

import CombinedPlanEditor from '@/components/admin/CombinedPlanEditor';
import { useActiveProjectId } from '@/lib/active-project-context';

export default function CombinedPlanPage() {
  const activeProjectId = useActiveProjectId();
  return <CombinedPlanEditor activeProjectId={activeProjectId} />;
}

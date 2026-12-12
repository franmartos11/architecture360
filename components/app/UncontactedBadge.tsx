'use client';

import { Suspense, use } from 'react';

function Pill({ count }: { count: number }) {
  if (!(count > 0)) return null;
  return (
    <span aria-label={`${count} sin contactar`} className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-brand-700 text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">
      {count}
    </span>
  );
}

function Resolved({ count }: { count: Promise<number> }) {
  return <Pill count={use(count)} />;
}

// Pastilla de consultas sin contactar (la misma que Leads en el menú del proyecto). Con una promesa (la del layout del
// servidor) se lee con use() dentro de Suspense, así el número no frena el render.
export default function UncontactedBadge({ count }: { count: Promise<number> | number }) {
  if (typeof count === 'number') return <Pill count={count} />;
  return (
    <Suspense fallback={null}>
      <Resolved count={count} />
    </Suspense>
  );
}

'use client';

import { Suspense, use } from 'react';

function Pill({ count }: { count: number }) {
  if (!(count > 0)) return null;
  return (
    <span aria-label={`${count} sin contactar`} className="text-[11px] font-semibold bg-red-500 text-white rounded-full px-1.5 leading-[17px] tabular-nums">
      {count}
    </span>
  );
}

function Resolved({ count }: { count: Promise<number> }) {
  return <Pill count={use(count)} />;
}

// Pastilla roja de consultas sin contactar. Con una promesa (la del layout del
// servidor) se lee con use() dentro de Suspense, así el número no frena el render.
export default function UncontactedBadge({ count }: { count: Promise<number> | number }) {
  if (typeof count === 'number') return <Pill count={count} />;
  return (
    <Suspense fallback={null}>
      <Resolved count={count} />
    </Suspense>
  );
}

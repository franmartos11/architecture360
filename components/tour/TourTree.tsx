'use client';

import { useT } from '@/lib/i18n/client';
import type { TourStop } from '@/lib/project-tour';
import { TOUR_FOCUS, type TourNav, type ViewState } from './tour-nav';

/** Todo el recorrido: cada capítulo con sus vistas (✓ las ya vistas). */
export default function TourTree({ nav, onPick, size }: { nav: TourNav; onPick: (stop: TourStop) => void; size: 'sm' | 'md' }) {
  const t = useT();
  return (
    <ol className="flex flex-col gap-1">
      {nav.chapters.map((c, ci) => (
        <li
          key={c.id}
          className={`rounded-[14px] p-3 flex flex-col gap-2.5 ${ci === nav.chapterIndex ? 'bg-white/[.08]' : ''}`}
        >
          <div className="flex items-baseline gap-2.5">
            <span className="w-3.5 text-[13px] text-[var(--theme-text-on-dark-muted)] tabular-nums">{ci + 1}</span>
            <span className="flex-1 min-w-0 truncate text-base font-semibold">{c.title}</span>
            <span className="shrink-0 text-xs text-[var(--theme-text-on-dark-muted)]">{t('sitio.recorrido.ambientes', { count: c.views.length })}</span>
          </div>
          <div className="flex flex-wrap gap-1.5 pl-6">
            {c.views.map(({ stop, state }) => (
              <ViewButton key={stop.nodeId} name={stop.name} state={state} size={size} onClick={() => onPick(stop)} />
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

function ViewButton({ name, state, size, onClick }: { name: string; state: ViewState; size: 'sm' | 'md'; onClick: () => void }) {
  const isCurrent = state === 'current';
  const done = state === 'done';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isCurrent ? 'true' : undefined}
      className={`${size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-3.5 text-sm'} rounded-full font-semibold flex items-center gap-1.5 transition-colors ${TOUR_FOCUS} ${
        isCurrent ? 'bg-[var(--theme-text-on-dark)] text-[var(--theme-bg-alt)]' : 'bg-white/[.08] hover:bg-white/[.16]'
      }`}
    >
      {done && (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m5 12 5 5 9-10" />
        </svg>
      )}
      {name}
    </button>
  );
}

'use client';

import { useState } from 'react';
import { useT } from '@/lib/i18n/client';
import type { TourStop } from '@/lib/project-tour';
import { MENU_ATTR, TOUR_FOCUS, TOUR_GLASS_STRONG, type TourNav, type TourNavChapter, type TourNavRoom } from './tour-nav';

const menuMark = { [MENU_ATTR]: '' };

// Todo el recorrido, en acordeón: un capítulo abierto a la vez (arranca el
// actual) con sus ambientes, la planta, cuántas vistas tiene cada uno y ✓ en
// los ya vistos. En escritorio sale arriba de la barra; en el celular, como
// hoja desde abajo.
export default function TourSheet({ nav, onPick, onClose }: { nav: TourNav; onPick: (stop: TourStop) => void; onClose: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(nav.chapterIndex);
  const list = <ChapterList nav={nav} open={open} onOpen={setOpen} onPick={onPick} />;

  return (
    <>
      <div
        {...menuMark}
        role="dialog"
        aria-label={t('sitio.recorrido.todoElRecorrido')}
        className={`hidden md:flex absolute z-40 left-1/2 -translate-x-1/2 bottom-[112px] w-[400px] max-h-[min(540px,calc(100%-136px))] overflow-y-auto rounded-[22px] p-2 flex-col gap-0.5 ${TOUR_GLASS_STRONG}`}
      >
        {list}
      </div>

      <div className="md:hidden absolute inset-0 z-40 bg-[rgba(15,15,14,.35)] flex flex-col justify-end animate-[fade-in_200ms_ease-out]">
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={onClose} className="flex-1 min-h-[60px]" />
        <div
          {...menuMark}
          role="dialog"
          aria-modal="true"
          aria-label={t('sitio.recorrido.todoElRecorrido')}
          className={`max-h-[86%] overflow-y-auto rounded-t-[28px] px-2.5 pt-2.5 pb-5 flex flex-col gap-1 ${TOUR_GLASS_STRONG}`}
        >
          <span aria-hidden="true" className="self-center w-9 h-1 rounded-full bg-[rgba(30,31,29,.25)]" />
          <div className="flex items-center justify-between pl-2">
            <span className="text-[17px] font-bold">{t('sitio.recorrido.todoElRecorrido')}</span>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('sitio.recorrido.cerrar')}
              className={`tour-bubble w-11 h-11 rounded-full flex items-center justify-center ${TOUR_FOCUS}`}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          {list}
        </div>
      </div>
    </>
  );
}

function ChapterList({ nav, open, onOpen, onPick }: { nav: TourNav; open: number; onOpen: (i: number) => void; onPick: (stop: TourStop) => void }) {
  return (
    <>
      {nav.chapters.map((c, ci) => (
        <ChapterRow
          key={c.id}
          chapter={c}
          n={ci + 1}
          current={ci === nav.chapterIndex}
          expanded={ci === open}
          onToggle={() => onOpen(ci === open ? -1 : ci)}
          onPick={onPick}
        />
      ))}
    </>
  );
}

function ChapterRow({ chapter, n, current, expanded, onToggle, onPick }: {
  chapter: TourNavChapter;
  n: number;
  current: boolean;
  expanded: boolean;
  onToggle: () => void;
  onPick: (stop: TourStop) => void;
}) {
  const t = useT();
  const meta = `${t('sitio.recorrido.ambientes', { count: chapter.rooms.length })} · ${t('sitio.recorrido.vistas', { count: chapter.views })}`;
  return (
    <div className={`rounded-2xl flex flex-col ${current ? 'bg-white/50' : ''}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={`rounded-2xl p-3 flex items-center gap-3 text-left ${TOUR_FOCUS}`}
      >
        <span aria-hidden="true" className="w-[26px] h-[26px] shrink-0 rounded-full border border-[rgba(30,31,29,.25)] text-xs font-semibold text-[#3A3B38] flex items-center justify-center">{n}</span>
        <span className="flex-1 min-w-0 flex flex-col gap-0.5">
          <span className="text-[15px] font-semibold truncate">{chapter.name}</span>
          <span className="text-xs text-[#3A3B38]">{chapter.tag ? `${chapter.tag} · ${meta}` : meta}</span>
        </span>
        <span aria-hidden="true" className={`flex text-[#3A3B38] transition-transform ${expanded ? 'rotate-180' : ''}`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
        </span>
      </button>
      {expanded && (
        <div className="flex flex-col gap-0.5 pl-[46px] pr-2 pb-2.5">
          {chapter.rooms.map(r => (
            <RoomButton key={r.first.nodeId} room={r} onClick={() => onPick(r.first)} />
          ))}
        </div>
      )}
    </div>
  );
}

function RoomButton({ room, onClick }: { room: TourNavRoom; onClick: () => void }) {
  const t = useT();
  const isCurrent = room.state === 'current';
  const done = room.state === 'done';
  const several = room.views > 1;
  const meta = [room.floorShort, several ? t('sitio.recorrido.vistas', { count: room.views }) : null].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isCurrent ? 'true' : undefined}
      data-state={room.state}
      className={`min-h-11 px-3 rounded-xl flex items-center gap-2.5 text-left transition-colors ${TOUR_FOCUS} ${
        isCurrent ? 'bg-[#1E1F1D] text-white' : 'hover:bg-white/60'
      }`}
    >
      <span className="w-3.5 shrink-0 flex text-[#1E5C38]">
        {done && (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5 12 5 5 9-10" />
          </svg>
        )}
      </span>
      <span className="flex-1 min-w-0 truncate text-sm font-medium">{room.name}</span>
      {meta && <span className={`shrink-0 text-xs ${isCurrent ? 'text-white/80' : 'text-[#3A3B38]'}`}>{meta}</span>}
    </button>
  );
}

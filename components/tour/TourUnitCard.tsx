'use client';

import { useT } from '@/lib/i18n/client';
import type { ChapterView } from '@/lib/project-tour';
import { TOUR_FOCUS, TOUR_PANEL } from './tour-nav';

type Typology = NonNullable<ChapterView['typology']>;

interface UnitCardProps {
  typology: Typology;
  showStatus: boolean;
  onContact?: () => void;
}

const dot = <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[#7FD69A] shrink-0" />;

// Mientras se recorre una tipología, todo el capítulo (no solo al final):
// cuántas hay disponibles, el listado y la consulta. En escritorio arriba a
// la derecha; en el celular, una franja arriba del dock.
export function TourUnitCardDesktop({ typology, showStatus, onContact }: UnitCardProps) {
  const t = useT();
  return (
    <div data-testid="tour-unit" className={`hidden md:flex absolute z-20 right-8 top-[92px] w-[280px] flex-col gap-3 rounded-2xl p-4 ${TOUR_PANEL}`}>
      <div className="flex flex-col gap-1 min-w-0">
        <span className="text-xs font-semibold uppercase tracking-[.08em] text-[var(--theme-text-on-dark-muted)]">{t('sitio.recorrido.estasRecorriendo')}</span>
        <span className="text-lg font-bold truncate">{typology.modelName}</span>
        {showStatus && (
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#7FD69A]">
            {dot}
            <span>{t('unidades.disponibles', { count: typology.available })}</span>
          </span>
        )}
      </div>
      <div className={`grid gap-2 ${onContact ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <a
          href={typology.unitsHref}
          className={`h-10 rounded-full border border-white/40 hover:bg-white/10 text-[13px] font-semibold flex items-center justify-center transition-colors ${TOUR_FOCUS}`}
        >
          {t('sitio.recorrido.verUnidades')}
        </a>
        {onContact && (
          <button type="button" onClick={onContact} className={`nav-cta h-10 text-[13px] font-semibold ${TOUR_FOCUS}`}>
            {t('sitio.recorrido.consultar')}
          </button>
        )}
      </div>
    </div>
  );
}

export function TourUnitCardMobile({ typology, showStatus, onContact }: UnitCardProps) {
  const t = useT();
  return (
    <div data-testid="tour-unit" className={`rounded-2xl py-2.5 pr-2.5 pl-3.5 flex items-center gap-2.5 ${TOUR_PANEL}`}>
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="text-[13px] font-bold truncate">{typology.modelName}</span>
        <span className="flex items-center gap-1.5 text-xs font-semibold min-w-0">
          {showStatus && (
            <>
              {dot}
              <span className="text-[#7FD69A] whitespace-nowrap">{t('unidades.disponibles', { count: typology.available })}</span>
              <span aria-hidden="true" className="text-[var(--theme-text-on-dark-muted)]">·</span>
            </>
          )}
          <a href={typology.unitsHref} className={`underline underline-offset-2 whitespace-nowrap ${TOUR_FOCUS}`}>
            {t('sitio.recorrido.verUnidades')}
          </a>
        </span>
      </div>
      {onContact && (
        <button type="button" onClick={onContact} className={`nav-cta shrink-0 h-11 px-[18px] text-sm font-semibold ${TOUR_FOCUS}`}>
          {t('sitio.recorrido.consultar')}
        </button>
      )}
    </div>
  );
}

'use client';

import { useT } from '@/lib/i18n/client';
import type { ChapterView } from '@/lib/project-tour';
import { TOUR_FOCUS, TOUR_GLASS } from './tour-nav';

type Typology = NonNullable<ChapterView['typology']>;

const dot = <span aria-hidden="true" className="w-[7px] h-[7px] rounded-full bg-[#2E9E5B] shrink-0" />;

// Arriba, sobre la foto: en una tipología, la disponibilidad en una pastilla
// (● 2 disponibles · Ver unidades · Consultar) y pantalla completa. En el
// celular la pastilla va a la izquierda y sin "Ver unidades" (no entra),
// salvo que no haya nada más que ofrecer.
export default function TourTopBar({
  typology,
  showStatus,
  onContact,
  back,
  fullscreen,
}: {
  typology?: Typology;
  showStatus: boolean;
  onContact?: () => void;
  back?: { label: string; onClick: () => void };
  fullscreen: { active: boolean; onToggle: () => void };
}) {
  const t = useT();
  const fsLabel = t(fullscreen.active ? 'unidad.tour.salirPantallaCompleta' : 'unidad.tour.pantallaCompleta');
  const status = typology && showStatus ? t('unidades.disponibles', { count: typology.available }) : null;
  const units = typology && (
    <a href={typology.unitsHref} className={`text-xs md:text-[13px] font-semibold underline underline-offset-2 decoration-[rgba(30,31,29,.35)] hover:decoration-current whitespace-nowrap ${TOUR_FOCUS}`}>
      {t('sitio.recorrido.verUnidades')}
    </a>
  );
  // En el celular "Ver unidades" solo si no hay Consultar (si no, no entra).
  const unitsOnPhone = !onContact;

  return (
    <div className="absolute z-30 top-3 left-3 right-3 md:top-6 md:left-6 md:right-6 flex items-center gap-2 pointer-events-none [&>*]:pointer-events-auto">
      {back && (
        <button
          type="button"
          onClick={back.onClick}
          aria-label={back.label}
          title={back.label}
          className={`md:order-1 shrink-0 w-12 h-12 md:w-[52px] md:h-[52px] rounded-full flex items-center justify-center ${TOUR_GLASS} ${TOUR_FOCUS}`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 6-6 6 6 6" />
          </svg>
        </button>
      )}

      {typology && (
        <div
          data-testid="tour-availability"
          className={`md:order-3 min-w-0 h-12 md:h-[52px] rounded-full py-1 pr-1 pl-3.5 md:pl-[18px] flex items-center gap-2.5 md:gap-3.5 ${TOUR_GLASS}`}
        >
          {status && (
            <span className="flex items-center gap-1.5 text-xs md:text-[13px] font-semibold text-[#1E5C38] whitespace-nowrap">
              {dot}
              {status}
            </span>
          )}
          <span className={unitsOnPhone ? 'contents' : 'hidden md:contents'}>{units}</span>
          {onContact && (
            <button
              type="button"
              onClick={onContact}
              className={`shrink-0 h-10 md:h-[42px] px-3.5 md:px-[18px] rounded-full bg-[#1E1F1D] text-white text-xs md:text-[13px] font-semibold transition-transform hover:scale-[1.04] ${TOUR_FOCUS}`}
            >
              {t('sitio.recorrido.consultar')}
            </button>
          )}
        </div>
      )}

      <span aria-hidden="true" className="md:order-2 flex-1" />

      <button
        type="button"
        onClick={fullscreen.onToggle}
        aria-label={fsLabel}
        title={fsLabel}
        className={`md:order-4 shrink-0 w-12 h-12 md:w-[52px] md:h-[52px] rounded-full flex items-center justify-center ${TOUR_GLASS} ${TOUR_FOCUS}`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={fullscreen.active ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
        </svg>
      </button>
    </div>
  );
}

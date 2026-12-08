'use client';

import { useLocale, useT } from '@/lib/i18n/client';
import type { ChapterView } from '@/lib/project-tour';
import { formatPrice } from '@/lib/units';
import { TOUR_FOCUS, TOUR_GLASS } from './tour-nav';

type Typology = NonNullable<ChapterView['typology']>;

const dot = <span aria-hidden="true" className="w-[7px] h-[7px] rounded-full bg-[#2E9E5B] shrink-0" />;

// Arriba, sobre la foto: en una tipología, una pastilla que dice qué se está
// recorriendo y qué hay en venta (Dúplex 1 · ● 2 disponibles, y debajo
// "Desde US$ 120.000"), con "Ver unidades ›" como acción; a la derecha,
// pantalla completa. "Consultar" va solo si el encabezado del sitio no está
// a la vista (recorrido suelto o pantalla completa): si no, quedaba debajo
// del "Contactar" del encabezado, otro botón igual. En el celular no entra:
// ahí están el Asistente y la › del final; tampoco entra el nombre, que en
// el celular ya está en la barra de abajo.
export default function TourTopBar({
  typology,
  name,
  showStatus,
  onContact,
  back,
  fullscreen,
}: {
  typology?: Typology;
  /** Lo que se recorre, como lo nombra la barra de abajo ("Dúplex 1", "Studio"). */
  name: string;
  showStatus: boolean;
  onContact?: () => void;
  back?: { label: string; onClick: () => void };
  fullscreen: { active: boolean; onToggle: () => void };
}) {
  const t = useT();
  const { locale } = useLocale();
  const fsLabel = t(fullscreen.active ? 'unidad.tour.salirPantallaCompleta' : 'unidad.tour.pantallaCompleta');
  const status = typology && showStatus ? t('unidades.disponibles', { count: typology.available }) : null;
  const price = typology?.fromPrice
    ? t('sitio.tipologias.desdePrecio', { precio: formatPrice(typology.fromPrice.amount, typology.fromPrice.currency, locale) })
    : null;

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
          className={`md:order-3 min-w-0 h-12 md:h-[52px] rounded-full py-1 pr-1 pl-4 md:pl-5 flex items-center gap-3 md:gap-4 ${TOUR_GLASS}`}
        >
          <span className="min-w-0 flex flex-col">
            <span className="min-w-0 flex items-center gap-1.5 text-xs md:text-[13px] font-semibold leading-tight whitespace-nowrap">
              {/* En el celular no entra todo y el nombre quedaba en "Studio …":
                  con el contador va solo él (la barra de abajo ya nombra lo que se recorre). */}
              <span className={status ? 'hidden md:block truncate' : 'truncate'}>{name}</span>
              {status && (
                <>
                  <span aria-hidden="true" className="hidden md:inline text-[var(--tour-fg-subtle)]">·</span>
                  {dot}
                  <span className="text-[var(--tour-ok)]">{status}</span>
                </>
              )}
            </span>
            {price && <span className="truncate text-[11px] md:text-xs font-medium leading-tight text-[var(--tour-fg-muted)]">{price}</span>}
          </span>
          {onContact && (
            <button
              type="button"
              onClick={onContact}
              className={`tour-bubble hidden md:flex shrink-0 h-[42px] px-4 rounded-full items-center text-[13px] font-semibold ${TOUR_FOCUS}`}
            >
              {t('sitio.recorrido.consultar')}
            </button>
          )}
          <a
            href={typology.unitsHref}
            aria-label={t('sitio.recorrido.verUnidades')}
            className={`shrink-0 h-10 md:h-[42px] pl-4 pr-3 md:pl-[18px] md:pr-3.5 rounded-full bg-[var(--tour-cta)] text-[var(--tour-on-cta)] flex items-center gap-1 text-xs md:text-[13px] font-semibold whitespace-nowrap transition-transform hover:scale-[1.04] ${TOUR_FOCUS}`}
          >
            <span className="md:hidden">{t('sitio.recorrido.unidades')}</span>
            <span className="hidden md:inline">{t('sitio.recorrido.verUnidades')}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 6 6 6-6 6" />
            </svg>
          </a>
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

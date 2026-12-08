'use client';

import type { CSSProperties } from 'react';
import { abrirChat, useBotonChatEnPagina } from '@/lib/chat/abrir-chat';
import { useT } from '@/lib/i18n/client';
import { TOUR_FOCUS, TOUR_GLASS } from './tour-nav';

// El Asistente IA, en vidrio como el resto del recorrido: abajo a la derecha
// en escritorio y, en el celular, arriba de la barra. Mientras está, el chat
// no muestra su burbuja flotante (tapaba la › de la barra). `onOpen` corre
// antes de abrirlo: el chat va en la página y en pantalla completa no se vería.
export default function TourChatButton({ style, onOpen }: { style?: CSSProperties; onOpen?: () => void }) {
  const t = useT();
  useBotonChatEnPagina();
  return (
    <button
      type="button"
      onClick={() => { onOpen?.(); abrirChat(); }}
      aria-label={t('resto.chat.asistenteIA')}
      style={style}
      className={`absolute z-30 right-3 md:right-6 h-12 md:h-[52px] w-12 md:w-auto md:px-[18px] rounded-full flex items-center justify-center gap-2 text-[13px] font-semibold ${TOUR_GLASS} ${TOUR_FOCUS}`}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="7" width="16" height="12" rx="3" />
        <path d="M12 7V4M9 12v1M15 12v1M2 13h2M20 13h2" />
      </svg>
      <span className="hidden md:inline whitespace-nowrap">{t('resto.chat.asistenteIA')}</span>
    </button>
  );
}

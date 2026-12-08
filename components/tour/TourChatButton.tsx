'use client';

import type { CSSProperties } from 'react';
import { BotMessageSquare } from 'lucide-react';
import { abrirChat, useBotonChatEnPagina } from '@/lib/chat/abrir-chat';
import { useT } from '@/lib/i18n/client';
import { TOUR_FOCUS, TOUR_GLASS } from './tour-nav';

// El Asistente IA, en vidrio como el resto del recorrido: abajo a la derecha
// en escritorio y, en el celular, arriba de la barra. Mientras está, el chat
// no muestra su burbuja flotante (tapaba la › de la barra).
export default function TourChatButton({ style }: { style?: CSSProperties }) {
  const t = useT();
  useBotonChatEnPagina();
  return (
    <button
      type="button"
      onClick={abrirChat}
      aria-label={t('resto.chat.asistenteIA')}
      style={style}
      className={`absolute z-30 right-3 md:right-6 h-12 md:h-[52px] w-12 md:w-auto md:px-[18px] rounded-full flex items-center justify-center gap-2 text-[13px] font-semibold ${TOUR_GLASS} ${TOUR_FOCUS}`}
    >
      <BotMessageSquare className="w-5 h-5" aria-hidden="true" />
      <span className="hidden md:inline whitespace-nowrap">{t('resto.chat.asistenteIA')}</span>
    </button>
  );
}

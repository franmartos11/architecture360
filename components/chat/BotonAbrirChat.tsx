'use client';

import { BotMessageSquare } from 'lucide-react';
import { abrirChat, useBotonChatEnPagina } from '@/lib/chat/abrir-chat';
import { useT } from '@/lib/i18n/client';

// Botón del asistente para ponerlo dentro de la página. Mientras está
// montado, el chat no muestra su burbuja flotante (ver lib/chat/abrir-chat.ts).
export default function BotonAbrirChat({ className = '', iconSize = 22 }: { className?: string; iconSize?: number }) {
  const t = useT();
  useBotonChatEnPagina();
  return (
    <button type="button" onClick={abrirChat} aria-label={t('resto.chat.abrir')} title={t('resto.chat.asistenteIA')} className={className}>
      <BotMessageSquare width={iconSize} height={iconSize} aria-hidden="true" />
    </button>
  );
}

'use client';

import { Bot, User } from 'lucide-react';
import type { WaMensaje } from '@/types/whatsapp-bot';
import { burbuja, tiempoCorto } from '@/app/admin/(authenticated)/(project)/leads/conversaciones-logica';

// Un mensaje del chat (WhatsApp o chat del sitio), como en Conversaciones del
// proyecto. Lo usan esa pantalla y el detalle de Consultas de la empresa.

export type MensajeConMedia = WaMensaje & { media_url: string | null };

// Burbujas del diseño: el cliente a la izquierda en blanco; a la derecha el
// bot (verde claro, con la marca BOT), el vendedor desde el panel (verde) y lo
// que se mandó desde el celular (beige).
export const TONO_BURBUJA = {
  cliente: { caja: 'bg-white border border-[#EBE8E2] text-gray-900 rounded-[4px_14px_14px_14px]', meta: 'text-gray-500' },
  bot: { caja: 'bg-brand-100 text-gray-900 rounded-[14px_4px_14px_14px]', meta: 'text-brand-800' },
  vendedor: { caja: 'bg-brand-700 text-white rounded-[14px_4px_14px_14px]', meta: 'text-white/75' },
  telefono: { caja: 'bg-[#EAE7E0] text-gray-900 rounded-[14px_4px_14px_14px]', meta: 'text-gray-600' },
} as const;
export const BURBUJA_CLASS = 'max-w-[85%] sm:max-w-[72%] px-3.5 py-2.5 text-[15px] leading-[1.45]';
export const ETIQUETA_CLASS = 'flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.08em] mb-1';
export const HORA_CLASS = 'text-[11px] mt-1 text-right tabular-nums';

export default function Burbuja({ m, vendedorNombre, onImgError }: { m: MensajeConMedia; vendedorNombre: string | null; onImgError: () => void }) {
  const { lado, etiqueta } = burbuja(m.autor, vendedorNombre);
  const derecha = lado === 'derecha';
  const tono = !derecha
    ? TONO_BURBUJA.cliente
    : m.autor === 'bot'
      ? TONO_BURBUJA.bot
      : m.autor === 'vendedor'
        ? TONO_BURBUJA.vendedor
        : TONO_BURBUJA.telefono;
  return (
    <div className={`flex ${derecha ? 'justify-end' : 'justify-start'}`}>
      <div className={`${BURBUJA_CLASS} ${tono.caja}`}>
        {etiqueta && (
          <div className={`${ETIQUETA_CLASS} ${tono.meta}`}>
            {m.autor === 'bot' ? <Bot className="w-3.5 h-3.5" aria-hidden="true" /> : <User className="w-3.5 h-3.5" aria-hidden="true" />}
            {etiqueta}
          </div>
        )}
        {m.tipo === 'imagen' && (
          m.media_url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={m.media_url} alt="Imagen del chat" onError={onImgError} className="rounded-xl max-h-64 mb-1.5" />
            : <div className="italic opacity-70">[Imagen no disponible]</div>
        )}
        {m.tipo === 'audio' && (
          m.media_url
            ? <audio controls src={m.media_url} className="max-w-full" />
            : <div className="italic opacity-70">[Audio no disponible]</div>
        )}
        {m.tipo === 'audio' && m.transcripcion && (
          <div className="mt-1 text-sm leading-relaxed opacity-80">“{m.transcripcion}”</div>
        )}
        {(m.tipo === 'documento' || m.tipo === 'otro') && !m.cuerpo && (
          <div className="italic opacity-70">[{m.tipo === 'documento' ? 'Documento' : 'Mensaje no compatible'}]</div>
        )}
        {m.cuerpo && <div className="whitespace-pre-wrap break-words">{m.cuerpo}</div>}
        <div className={`${HORA_CLASS} ${tono.meta}`}>{tiempoCorto(m.orden_at ?? m.enviado_at)}</div>
      </div>
    </div>
  );
}

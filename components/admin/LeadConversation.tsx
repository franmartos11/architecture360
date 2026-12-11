'use client';

import { useEffect, useRef, useState } from 'react';
import Burbuja, { type MensajeConMedia } from '@/components/admin/ChatBurbuja';

// La charla con el bot de la que salió una consulta (WhatsApp o chat del sitio),
// solo para leer, en el detalle de Consultas. La trae la misma ruta que
// Conversaciones del proyecto (gestor en adelante). Se pide al abrirla; si la
// consulta es nueva, viene abierta: es lo primero que hay que leer antes de escribirle.

interface Loaded { canal: 'web' | 'whatsapp'; mensajes: MensajeConMedia[] }

export default function LeadConversation({ conversationId, startOpen, onReply }: {
  conversationId: string;
  startOpen: boolean;
  /** Abre la charla en Conversaciones del proyecto (solo WhatsApp: la del sitio no se responde). */
  onReply?: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [state, setState] = useState<{ id: string; data: Loaded | null; error: boolean } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const current = state?.id === conversationId ? state : null;

  useEffect(() => {
    if (!open || current) return;
    let cancelled = false;
    fetch(`/api/admin/whatsapp-bot/conversaciones/${encodeURIComponent(conversationId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = await res.json();
        const data: Loaded = { canal: body.conversacion?.canal === 'web' ? 'web' : 'whatsapp', mensajes: body.mensajes ?? [] };
        if (!cancelled) setState({ id: conversationId, data, error: false });
      })
      .catch(() => { if (!cancelled) setState({ id: conversationId, data: null, error: true }); });
    return () => { cancelled = true; };
  }, [open, current, conversationId]);

  // Como un chat: se ve lo último.
  useEffect(() => {
    const box = boxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [current?.data]);

  const data = current?.data ?? null;
  const title = data ? (data.canal === 'web' ? 'Charla en el chat del sitio' : 'Charla por WhatsApp') : 'Charla con el bot';

  return (
    <section aria-label="Conversación" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-x-2 flex-wrap">
        <h3 className="m-0 text-[13px] font-medium text-gray-700">
          {title}{data ? <span className="font-normal text-gray-500 max-sm:hidden"> · {data.mensajes.length} {data.mensajes.length === 1 ? 'mensaje' : 'mensajes'}</span> : null}
        </h3>
        <span className="flex items-center gap-1 ml-auto">
          {open && data?.canal === 'whatsapp' && onReply && (
            <button type="button" onClick={onReply} className="inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-semibold text-brand-700 hover:underline">Responder</button>
          )}
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-semibold text-brand-700 hover:underline">
            {open ? 'Ocultar' : 'Ver la charla'}
          </button>
        </span>
      </div>
      {open && !current && <p className="m-0 text-sm text-gray-600">Cargando la charla…</p>}
      {open && current?.error && <p role="alert" className="m-0 text-sm text-red-700">No se pudo cargar la charla.</p>}
      {open && data && (
        data.mensajes.length === 0
          ? <p className="m-0 text-sm text-gray-600">La charla no tiene mensajes.</p>
          : (
            <div ref={boxRef} className="max-h-[420px] overflow-y-auto overscroll-contain rounded-[10px] bg-[#F5F3EE] p-3 flex flex-col gap-2">
              {data.mensajes.map((m) => <Burbuja key={m.id} m={m} vendedorNombre="Vendedor" onImgError={() => {}} />)}
            </div>
          )
      )}
    </section>
  );
}

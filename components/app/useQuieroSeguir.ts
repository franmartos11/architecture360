'use client';

import { useState } from 'react';

const ERROR = 'No se pudo mandar el pedido. Probá de nuevo.';

/**
 * "Quiero seguir" de una empresa en prueba: pide pasar a cliente
 * (POST /api/admin/empresa/cupo con tipo pasar_a_cliente). Lo usan la banda de
 * la prueba y el aviso de "Nuevo proyecto" en Proyectos. `pending`: ya hay un
 * pedido esperando respuesta (lo trae el servidor).
 */
export function useQuieroSeguir(pending: boolean) {
  const [asked, setAsked] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/empresa/cupo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tipo: 'pasar_a_cliente' }),
      });
      if (res.ok) {
        setAsked(true);
      } else {
        const data = await res.json().catch(() => ({}));
        setError(typeof data.error === 'string' ? data.error : ERROR);
      }
    } catch {
      setError(ERROR);
    } finally {
      setSending(false);
    }
  };

  return { asked: asked || pending, sending, error, ask };
}

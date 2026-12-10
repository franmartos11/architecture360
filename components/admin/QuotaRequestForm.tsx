'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';

interface PendingRequest {
  id: string;
  requestedMax: number;
  note: string | null;
  createdAt: string;
}

const FIELD = 'w-full min-h-[44px] px-3.5 rounded-[10px] border border-gray-200 bg-white text-sm text-gray-900 outline-none focus:border-brand-700 placeholder:text-gray-500';
const PRIMARY_BTN = 'min-h-[44px] px-5 rounded-[10px] bg-brand-700 text-white text-sm font-semibold disabled:opacity-60';
const SECONDARY_BTN = 'min-h-[44px] px-5 rounded-[10px] border border-gray-200 bg-white text-sm font-semibold text-gray-900 disabled:opacity-60';

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', timeZone: 'America/Argentina/Buenos_Aires' });

// Pedir más proyectos al equipo de Atrium. Solo para administradores (y fuera
// del modo soporte): el que lo monta decide dónde mostrarlo.
export default function QuotaRequestForm({ maxProjects }: { maxProjects: number }) {
  const toast = useToast();
  const [pending, setPending] = useState<PendingRequest | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [requestedMax, setRequestedMax] = useState(String(maxProjects + 1));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    fetch('/api/admin/empresa/cupo')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((d: { request: PendingRequest | null }) => setPending(d.request))
      .catch((err) => console.error('[QuotaRequestForm] no se pudo leer el pedido', err))
      .finally(() => setLoaded(true));

  useEffect(() => {
    load();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/admin/empresa/cupo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestedMax: Number(requestedMax), note: note.trim() || undefined }),
      });
      if (res.ok) {
        toast('Pedido enviado. Te avisamos cuando lo veamos.');
        setOpen(false);
        setNote('');
        await load();
        return;
      }
      const body = await res.json().catch(() => ({}));
      toast(body.error ?? 'No se pudo enviar el pedido.', 'error');
      if (res.status === 409) await load();
    } catch {
      toast('No se pudo enviar el pedido.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) return null;

  if (pending) {
    return (
      <p className="m-0 text-sm text-gray-900">
        Pediste {pending.requestedMax} proyectos el {formatDate(pending.createdAt)}. Te avisamos cuando lo veamos.
      </p>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={SECONDARY_BTN}>
        Pedir más proyectos
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-gray-900">
        ¿Cuántos proyectos querrías tener en total?
        <input
          type="number"
          inputMode="numeric"
          min={maxProjects + 1}
          step={1}
          required
          value={requestedMax}
          onChange={(e) => setRequestedMax(e.target.value)}
          className={FIELD}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-gray-900">
        Nota (opcional)
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={1000}
          rows={3}
          placeholder="Contanos para qué los necesitás"
          className={`${FIELD} py-2.5 font-normal`}
        />
      </label>
      <div className="flex gap-2 flex-wrap">
        <button type="submit" disabled={busy || Number(requestedMax) <= maxProjects} className={PRIMARY_BTN}>
          Enviar pedido
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className={SECONDARY_BTN}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

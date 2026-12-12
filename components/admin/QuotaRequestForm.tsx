'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { btnPrimary, fieldClass } from '@/components/admin/panel-ui';
import type { QuotaRequest as PendingRequest } from '@/lib/company/quota-request';

const CHIPS = [1, 2, 5] as const;

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', timeZone: 'America/Argentina/Buenos_Aires' });

// Pedir más proyectos al equipo de Atrium. Solo para administradores (y fuera
// del modo soporte): el que lo monta decide dónde mostrarlo. Con `initialRequest`
// (el pedido pendiente que ya trajo el servidor, o null si no hay) no lo pide al montar.
// `onChange`: el pedido pendiente después de enviar uno (o de leerlo de nuevo).
export default function QuotaRequestForm({ maxProjects, initialRequest, onChange }: {
  maxProjects: number; initialRequest?: PendingRequest | null; onChange?: (request: PendingRequest | null) => void;
}) {
  const toast = useToast();
  const [pending, setPending] = useState<PendingRequest | null>(initialRequest ?? null);
  const [loaded, setLoaded] = useState(initialRequest !== undefined);
  const [extra, setExtra] = useState<(typeof CHIPS)[number]>(1);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    fetch('/api/admin/empresa/cupo')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((d: { request: PendingRequest | null }) => { setPending(d.request); return d.request; })
      .catch((err) => { console.error('[QuotaRequestForm] no se pudo leer el pedido', err); return undefined; })
      .finally(() => setLoaded(true));

  const yaVino = initialRequest !== undefined;
  useEffect(() => {
    if (!yaVino) load();
  }, [yaVino]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/admin/empresa/cupo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestedMax: maxProjects + extra, note: note.trim() || undefined }),
      });
      if (res.ok) {
        toast('Pedido enviado. Te avisamos cuando lo veamos.');
        setExtra(1);
        setNote('');
        const r = await load();
        if (r !== undefined) onChange?.(r);
        return;
      }
      const body = await res.json().catch(() => ({}));
      toast(body.error ?? 'No se pudo enviar el pedido.', 'error');
      if (res.status === 409) {
        const r = await load();
        if (r !== undefined) onChange?.(r);
      }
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

  return (
    <form onSubmit={submit} className="flex flex-col gap-3.5">
      <div role="radiogroup" aria-labelledby="cupo-extra-label" className="flex flex-col gap-1.5">
        <span id="cupo-extra-label" className="text-sm font-semibold text-gray-900">Pedir más proyectos</span>
        <div className="flex gap-2 flex-wrap">
          {CHIPS.map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={extra === n}
              onClick={() => setExtra(n)}
              className={`min-h-[44px] sm:min-h-10 min-w-[64px] px-4 rounded-[10px] border text-sm font-semibold transition-colors ${
                extra === n ? 'border-brand-700 bg-brand-50 text-brand-700' : 'border-gray-300 bg-white text-gray-900 hover:border-gray-400'
              }`}
            >
              +{n}
            </button>
          ))}
        </div>
        <span className="text-[13px] text-gray-600">Quedarías con {maxProjects + extra} proyectos en total.</span>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-gray-900">
        Para qué (opcional)
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={1000}
          placeholder="Ej.: lanzamos un loteo en marzo"
          className={`${fieldClass} font-normal`}
        />
      </label>
      <div>
        <button type="submit" disabled={busy} className={btnPrimary}>
          Enviar pedido
        </button>
      </div>
    </form>
  );
}

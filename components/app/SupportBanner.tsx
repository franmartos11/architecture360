'use client';

import { useEffect, useState } from 'react';
import { LifeBuoy } from 'lucide-react';

const STATUS_NOTE: Record<string, string> = { pending: ' (pendiente)', blocked: ' (bloqueada)' };

// Franja del modo soporte: el admin global está trabajando en los proyectos
// de otra empresa. No va fija: el menú lateral del proyecto ya se pega
// debajo de la barra (md:top-14) y la franja lo taparía.
// Spec: docs/superpowers/specs/2026-12-10-modo-soporte-design.md
export default function SupportBanner({ companyName, companyStatus, expiresAt }: { companyName: string; companyStatus: string; expiresAt: string }) {
  const [expired, setExpired] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // Al vencer, la base ya no da acceso: se avisa en vez de dejar que fallen los guardados.
  useEffect(() => {
    // Con 0 o menos el timeout corre enseguida (el servidor ya no manda sesiones vencidas).
    const ms = Math.max(0, Date.parse(expiresAt) - Date.now());
    const timer = window.setTimeout(() => setExpired(true), Math.min(ms, 2 ** 31 - 1));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  const leave = async () => {
    setLeaving(true);
    try {
      await fetch('/api/admin/plataforma/soporte', { method: 'DELETE' });
    } finally {
      window.location.assign('/admin/plataforma');
    }
  };

  const until = new Date(expiresAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

  return (
    <div role="status" className={`border-b ${expired ? 'bg-red-100 border-red-200 text-red-900' : 'bg-amber-100 border-amber-200 text-amber-950'}`}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-[44px] py-1.5 flex items-center gap-3 flex-wrap text-sm">
        <LifeBuoy className="w-4 h-4 shrink-0" aria-hidden />
        <span className="min-w-0">
          {expired ? (
            <>La sesión de soporte en <strong className="font-semibold">{companyName}</strong> venció: ya no podés guardar cambios ahí.</>
          ) : (
            <>
              Modo soporte en <strong className="font-semibold">{companyName}</strong>{STATUS_NOTE[companyStatus] ?? ''} hasta las{' '}
              <span suppressHydrationWarning>{until}</span>
            </>
          )}
        </span>
        <button
          type="button"
          onClick={leave}
          disabled={leaving}
          className="ml-auto min-h-[36px] px-3 rounded-[8px] bg-white/70 hover:bg-white font-semibold disabled:opacity-60"
        >
          {expired ? 'Volver a Plataforma' : 'Salir del soporte'}
        </button>
      </div>
    </div>
  );
}

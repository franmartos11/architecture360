'use client';

import { useEffect, useState } from 'react';
import { LifeBuoy } from 'lucide-react';

const STATUS_NOTE: Record<string, string> = { pending: ' (pendiente)', blocked: ' (bloqueada)' };

// Franja del modo soporte: el admin global está trabajando en los proyectos
// de otra empresa. No va fija: el menú lateral del proyecto ya se pega
// debajo de la barra (--app-bar-h) y la franja lo taparía.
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

  return (
    <div role="status" className={`border-b ${expired ? 'bg-red-100 border-red-200 text-red-900' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
      <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-2 flex items-center gap-x-3 gap-y-2 flex-wrap text-[13px]">
        <LifeBuoy className="w-[15px] h-[15px] shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 basis-[240px]">
          {expired ? (
            <>La sesión de soporte en <strong className="font-semibold">{companyName}</strong> venció: ya no podés guardar cambios ahí.</>
          ) : (
            <>
              <strong className="font-semibold">Modo soporte en {companyName}{STATUS_NOTE[companyStatus] ?? ''}.</strong>{' '}
              La sesión queda registrada a tu nombre. Termina sola a las 2 horas.
            </>
          )}
        </span>
        <button
          type="button"
          onClick={leave}
          disabled={leaving}
          className="min-h-[44px] sm:min-h-[36px] px-3 rounded-[8px] bg-white border border-amber-200 text-gray-900 text-sm font-medium whitespace-nowrap hover:bg-gray-50 disabled:opacity-60"
        >
          {expired ? 'Volver a Plataforma' : 'Salir de soporte'}
        </button>
      </div>
    </div>
  );
}

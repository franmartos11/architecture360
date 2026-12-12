'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { Card, CardHeader } from '@/components/admin/panel-ui';
import type { PrimerosPasos as Datos } from '@/lib/company/primeros-pasos';

// Tarjeta de "Primeros pasos" de las empresas nuevas (arriba de Proyectos y Tablero).
// Los pasos vienen tildados del servidor; "Ocultar" la saca para toda la empresa.
export default function PrimerosPasos({ datos }: { datos: Datos | null | undefined }) {
  const [oculta, setOculta] = useState(false);
  const [ocultando, setOcultando] = useState(false);
  const [error, setError] = useState('');
  if (!datos || oculta) return null;

  const hechos = datos.pasos.filter((p) => p.done).length;

  const ocultar = async () => {
    setOcultando(true);
    setError('');
    try {
      const res = await fetch('/api/admin/empresa/primeros-pasos', { method: 'DELETE' });
      if (res.ok) { setOculta(true); return; }
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? 'No se pudo ocultar. Probá de nuevo.');
    } catch {
      setError('No se pudo ocultar. Probá de nuevo.');
    } finally {
      setOcultando(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title={`Primeros pasos · ${hechos} de ${datos.pasos.length}`}
        action={
          <button type="button" onClick={ocultar} disabled={ocultando} className="min-h-[44px] px-2 text-[13px] font-medium text-gray-600 hover:text-gray-900 disabled:opacity-50">
            Ocultar
          </button>
        }
      />
      <ul className="m-0 mt-2 p-0 list-none flex flex-col">
        {datos.pasos.map((p) => (
          <li key={p.key}>
            <Link prefetch={false} href={p.href} className="flex items-center gap-3 min-h-[44px] py-1.5 text-sm text-gray-900 hover:text-black">
              <span
                aria-hidden="true"
                className={`shrink-0 w-5 h-5 rounded-full border flex items-center justify-center ${p.done ? 'bg-brand-700 border-brand-700 text-white' : 'border-gray-300 bg-white'}`}
              >
                {p.done && <Check size={12} strokeWidth={3} />}
              </span>
              <span className={p.done ? 'text-gray-500 line-through' : 'font-medium'}>{p.label}</span>
              <span className="sr-only">{p.done ? ' (hecho)' : ' (falta)'}</span>
            </Link>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="m-0 mt-2 text-sm text-red-700">{error}</p>}
    </Card>
  );
}

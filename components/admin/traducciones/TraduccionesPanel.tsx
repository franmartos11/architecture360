'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useToast } from '@/components/ui/ToastProvider';
import ErrorState from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { PageHeader, btnPrimary, SegmentedTabs } from '@/components/admin/panel-ui';
import type { ItemTraduccion } from '@/lib/i18n/contenido/listado';
import type { Seccion } from '@/lib/i18n/contenido/campos';

// Pantalla "Traducciones": el contenido del proyecto en inglés, para revisar
// y corregir. Cada corrección se guarda sola (como el resto del panel).
// "Traducir ahora" y "Volver a traducir" gastan IA: administrador en adelante.
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)

type Listado = { activo: boolean; items: ItemTraduccion[]; resumen: { total: number; pendientes: number } };
type Filtro = 'todo' | 'revisar';

const SECCIONES: { key: Seccion; titulo: string }[] = [
  { key: 'proyecto', titulo: 'Proyecto' },
  { key: 'sitio', titulo: 'Sitio' },
  { key: 'obra', titulo: 'Avance de obra' },
  { key: 'amenities', titulo: 'Amenities' },
  { key: 'unidades', titulo: 'Unidades' },
  { key: 'pisos', titulo: 'Pisos' },
  { key: 'recorridos', titulo: 'Recorridos 360°' },
  { key: 'ubicacion', titulo: 'Ubicación' },
  { key: 'otros', titulo: 'Otros' },
];

const GUARDAR_TRAS_MS = 800;

const pendientesDe = (items: ItemTraduccion[]) => new Set(items.filter(i => i.estado !== 'ok').map(i => i.clave));

async function pedirListado(url: string): Promise<Listado> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

export default function TraduccionesPanel({ projectId, puedeTraducir }: { projectId: string; puedeTraducir: boolean }) {
  const toast = useToast();
  const [listado, setListado] = useState<Listado | null>(null);
  const [fallo, setFallo] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>('todo');
  // Lo que había para revisar al elegir el filtro (o al recargar): una fila
  // que se corrige no desaparece mientras se escribe.
  const [paraRevisar, setParaRevisar] = useState<Set<string>>(new Set());
  const [traduciendo, setTraduciendo] = useState<string | null>(null); // '*' = todo, o la clave
  // Sube al recargar después de traducir: los campos toman el texto nuevo.
  const [version, setVersion] = useState(0);
  const base = `/api/admin/traducciones?projectId=${encodeURIComponent(projectId)}`;

  const aplicar = useCallback((l: Listado) => {
    setListado(l);
    setParaRevisar(pendientesDe(l.items));
    setFallo(false);
    setVersion(v => v + 1);
  }, []);
  const cargar = useCallback(() => pedirListado(base).then(aplicar, () => setFallo(true)), [base, aplicar]);

  useEffect(() => {
    let vivo = true;
    pedirListado(base).then(l => { if (vivo) aplicar(l); }, () => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, [base, aplicar]);

  const traducir = async (clave?: string) => {
    setTraduciendo(clave ?? '*');
    try {
      const res = await fetch(`/api/admin/traducciones/traducir?projectId=${encodeURIComponent(projectId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(clave ? { claves: [clave] } : {}),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast(body?.error ?? 'No se pudo traducir.', 'error');
        return;
      }
      const n = body?.traducidos ?? 0;
      const faltan = body?.fallidos ?? 0;
      toast(`Listo: ${n} ${n === 1 ? 'texto traducido' : 'textos traducidos'}.${faltan ? ` ${faltan} quedaron sin traducir: probá de nuevo en un rato.` : ''}`);
      await cargar();
    } catch {
      toast('No se pudo traducir.', 'error');
    } finally {
      setTraduciendo(null);
    }
  };

  const reemplazar = (nuevo: ItemTraduccion) =>
    setListado(l => l && { ...l, items: l.items.map(i => (i.clave === nuevo.clave ? nuevo : i)) });

  const cabecera = (
    <PageHeader
      eyebrow="Sitio web"
      title="Traducciones"
      description="Lo que cargaste, en inglés. Se traduce solo; corregí lo que quieras y se guarda al instante."
      actions={puedeTraducir && listado?.activo ? (
        <button type="button" className={btnPrimary} disabled={traduciendo !== null} onClick={() => void traducir()}>
          {traduciendo === '*' ? 'Traduciendo…' : 'Traducir ahora'}
        </button>
      ) : undefined}
    />
  );

  if (fallo) return <div className="flex flex-col gap-6">{cabecera}<ErrorState message="No se pudieron cargar las traducciones." onRetry={() => { setFallo(false); setListado(null); void cargar(); }} /></div>;
  if (!listado) {
    return (
      <div className="flex flex-col gap-6">
        {cabecera}
        <div className="flex flex-col gap-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
      </div>
    );
  }
  if (!listado.activo) {
    return (
      <div className="flex flex-col gap-6">
        {cabecera}
        <div className="rounded-xl border border-[#ECE9E3] bg-gray-50 px-4 py-3.5 text-sm text-gray-700">
          <p className="m-0 font-semibold text-gray-900">El sitio en inglés está apagado.</p>
          <p className="m-0 mt-1">
            <Link href="/admin/settings" className="font-medium underline underline-offset-2">Activalo en Configuración</Link>
            {' '}y el contenido se traduce solo.
          </p>
        </div>
      </div>
    );
  }

  const visibles = listado.items.filter(i => filtro === 'todo' || paraRevisar.has(i.clave));
  const pendientes = listado.items.filter(i => i.estado !== 'ok').length;

  return (
    <div className="flex flex-col gap-6">
      {cabecera}
      <SegmentedTabs<Filtro>
        label="Mostrar"
        value={filtro}
        onChange={v => {
          if (v === 'revisar') setParaRevisar(pendientesDe(listado.items));
          setFiltro(v);
        }}
        options={[
          { value: 'todo', label: `Todo (${listado.items.length})` },
          { value: 'revisar', label: `Para revisar (${pendientes})` },
        ]}
      />
      {visibles.length === 0 && (
        <p className="m-0 text-sm text-gray-600">{filtro === 'revisar' ? 'Nada para revisar: está todo traducido.' : 'Todavía no cargaste texto para traducir.'}</p>
      )}
      {SECCIONES.map(({ key, titulo }) => {
        const items = visibles.filter(i => i.seccion === key);
        if (!items.length) return null;
        return (
          <section key={key} className="flex flex-col gap-3">
            <h2 className="m-0 text-[15px] font-semibold text-gray-900">{titulo}</h2>
            <ul className="m-0 p-0 list-none flex flex-col gap-3">
              {items.map(i => (
                <Fila
                  key={`${i.clave}#${version}`}
                  item={i}
                  url={base}
                  puedeTraducir={puedeTraducir}
                  traduciendo={traduciendo}
                  onGuardado={reemplazar}
                  onTraducir={() => void traducir(i.clave)}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Fila({ item, url, puedeTraducir, traduciendo, onGuardado, onTraducir }: {
  item: ItemTraduccion;
  url: string;
  puedeTraducir: boolean;
  traduciendo: string | null;
  onGuardado: (i: ItemTraduccion) => void;
  onTraducir: () => void;
}) {
  const toast = useToast();
  const [valor, setValor] = useState(item.texto ?? '');
  const pendiente = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const guardar = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const texto = pendiente.current;
    if (texto === null) return;
    pendiente.current = null;
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clave: item.clave, texto }),
      });
      if (!res.ok) throw new Error(String(res.status));
      onGuardado(await res.json());
    } catch {
      toast('No se pudo guardar la traducción.', 'error');
    }
  }, [url, item.clave, onGuardado, toast]);

  // Si se sale de la pantalla con algo sin guardar, se guarda igual.
  const guardarRef = useRef(guardar);
  useEffect(() => { guardarRef.current = guardar; }, [guardar]);
  useEffect(() => () => { void guardarRef.current(); }, []);

  const cambiar = (texto: string) => {
    setValor(texto);
    pendiente.current = texto;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void guardar(), GUARDAR_TRAS_MS);
  };

  const marca = item.estado === 'sin-traducir'
    ? { texto: 'Sin traducir', clase: 'bg-gray-100 text-gray-700' }
    : item.estado === 'ok' ? null
      : { texto: 'Cambió el original, revisá la traducción', clase: 'bg-amber-50 text-amber-800' };
  const filas = Math.min(12, Math.max(2, valor.split('\n').length + Math.floor(valor.length / 70)));

  return (
    <li className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 flex flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[13px] font-medium text-gray-600">{item.contexto}</span>
        {marca && <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${marca.clase}`}>{marca.texto}</span>}
        {item.editada && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-brand-50 text-brand-800">Corregida</span>}
        {puedeTraducir && (
          <button
            type="button"
            onClick={onTraducir}
            disabled={traduciendo !== null}
            className="ml-auto min-h-[36px] px-2.5 rounded-lg text-[13px] font-semibold text-gray-900 hover:bg-gray-100 disabled:opacity-50"
          >
            {traduciendo === item.clave ? 'Traduciendo…' : item.texto === null ? 'Traducir' : 'Volver a traducir'}
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="m-0 mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">Castellano</p>
          <p className="m-0 text-sm text-gray-800 whitespace-pre-line">{item.fuente}</p>
        </div>
        <label className="flex flex-col">
          <span className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">Inglés</span>
          <textarea
            aria-label={`Inglés: ${item.contexto}`}
            value={valor}
            rows={filas}
            placeholder="Sin traducir todavía"
            onChange={e => cambiar(e.target.value)}
            onBlur={() => void guardar()}
            className="w-full px-3 py-2 rounded-[10px] border border-gray-300 bg-white text-sm text-gray-900 outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-500/30 resize-y"
          />
        </label>
      </div>
    </li>
  );
}

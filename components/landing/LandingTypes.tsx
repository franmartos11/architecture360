'use client';

import { useState } from 'react';
import { Eye, Compass, MessageCircle } from 'lucide-react';
import { demoHref } from '@/lib/landing';

// Demo de los tipos de desarrollo (lib/project-types.ts): el visitante
// cambia de tipo, toca una unidad/lote/espacio en el plano y ve lo que vería
// un comprador. Datos inventados pero coherentes con el resto de la landing
// (la 4B de 52 m² a USD 98.000 es la del hero, el chat y el plan de pagos).

type Estado = 'disponible' | 'reservada' | 'vendida';

interface Item {
  id: string;
  /** Nombre corto en el plano. */
  corto: string;
  /** Nombre completo en la ficha. */
  nombre: string;
  estado?: Estado;
  detalle: string;
  precio?: string;
  /** Peso relativo del ancho (lotes y espacios). */
  ancho?: number;
}

interface Fila {
  label: string;
  items: Item[];
}

interface Tipo {
  id: string;
  label: string;
  title: string;
  copy: string;
  puntos: string[];
  forma: 'torre' | 'loteo' | 'casas' | 'unico';
  filas: Fila[];
  inicial: string;
  acciones: string[];
}

const usd = (n: number) => `USD ${n.toLocaleString('es-AR')}`;

// Edificio: 8 pisos × 4 unidades. Estado determinístico para que la demo no
// cambie entre recargas.
const TIPOLOGIAS = {
  A: { detalle: '3 ambientes, 78 m², balcón corrido', base: 134000 },
  B: { detalle: '2 ambientes, 52 m², balcón norte', base: 92000 },
  C: { detalle: '2 ambientes, 55 m², vista al río', base: 95000 },
  D: { detalle: 'Monoambiente, 38 m²', base: 66000 },
} as const;
const VENDIDAS = new Set(['1A', '1D', '2A', '2C', '3D', '5A', '6C', '7B']);
const RESERVADAS = new Set(['2B', '5D', '7A', '8C']);

const edificio: Fila[] = Array.from({ length: 8 }, (_, i) => {
  const piso = 8 - i;
  return {
    label: String(piso),
    items: (Object.keys(TIPOLOGIAS) as (keyof typeof TIPOLOGIAS)[]).map((l) => {
      const id = `${piso}${l}`;
      return {
        id,
        corto: id,
        nombre: `Unidad ${id}`,
        estado: VENDIDAS.has(id) ? 'vendida' : RESERVADAS.has(id) ? 'reservada' : 'disponible',
        detalle: `${TIPOLOGIAS[l].detalle}, ${piso}.º piso`,
        precio: usd(TIPOLOGIAS[l].base + piso * 1500),
      } satisfies Item;
    }),
  };
});

const LOTES: [number, number, Estado][] = [
  [1, 380, 'vendida'], [2, 380, 'vendida'], [3, 420, 'disponible'], [4, 450, 'reservada'],
  [5, 450, 'disponible'], [6, 520, 'disponible'], [7, 600, 'disponible'], [8, 420, 'vendida'],
  [9, 380, 'disponible'], [10, 380, 'disponible'], [11, 450, 'vendida'], [12, 450, 'disponible'],
  [13, 500, 'reservada'], [14, 640, 'disponible'],
];
const lote = ([n, m2, estado]: (typeof LOTES)[number]): Item => ({
  id: `L${n}`,
  corto: String(n),
  nombre: `Lote ${n}`,
  estado,
  detalle: `${m2} m², etapa 1`,
  precio: usd(Math.round((m2 * 82) / 500) * 500),
  ancho: m2,
});

const DUPLEX: Estado[][] = [
  ['vendida', 'disponible'],
  ['disponible', 'disponible'],
  ['reservada', 'vendida'],
  ['disponible', 'reservada'],
];

const TIPOS: Tipo[] = [
  {
    id: 'edificio',
    label: 'Edificio',
    title: 'Torres con pisos y unidades',
    copy: 'El comprador entra por la vista aérea, elige la torre, el piso y la unidad, y ve las fotos de la vista según la orientación de ese piso.',
    puntos: ['Vista aérea con las torres marcadas', 'Vista por piso, con las fotos de cada orientación', 'Recorrido 360° por tipología y espacios comunes'],
    forma: 'torre',
    filas: edificio,
    inicial: '4B',
    acciones: ['Recorrer en 360°', 'Ver la vista desde el piso'],
  },
  {
    id: 'loteo',
    label: 'Loteo',
    title: 'El plano de subdivisión, lote por lote',
    copy: 'Cada lote pintado según su estado, con superficie y precio. Un lote no es una vivienda: se muestra lo que importa para elegirlo.',
    puntos: ['Plano de subdivisión que se toca', 'Superficie, precio y estado de cada lote', 'Mapa con lo que hay cerca del barrio'],
    forma: 'loteo',
    filas: [
      { label: 'Calle 1', items: LOTES.slice(0, 7).map(lote) },
      { label: 'Calle 2', items: LOTES.slice(7).map(lote) },
    ],
    inicial: 'L7',
    acciones: ['Ver en el plano', 'Ver el entorno'],
  },
  {
    id: 'casas',
    label: 'Dúplex y casas',
    title: 'Cada casa, una unidad con todo lo suyo',
    copy: 'Fachada, planos, ambientes en 360° y plan de pagos por unidad. Sirve para conjuntos de dúplex y para una casa sola.',
    puntos: ['Vista aérea del conjunto o frontal de la casa', 'Planos y modelo 3D de la vivienda', 'Plan de pagos calculado por unidad'],
    forma: 'casas',
    filas: DUPLEX.map((par, i) => ({
      label: `Dúplex ${i + 1}`,
      items: par.map((estado, j) => {
        const id = `D${i + 1}${j ? 'B' : 'A'}`;
        return {
          id,
          corto: j ? 'B' : 'A',
          nombre: `Dúplex ${i + 1}, unidad ${j ? 'B' : 'A'}`,
          estado,
          detalle: j ? '3 dormitorios, 142 m², jardín propio' : '2 dormitorios, 118 m², patio y cochera',
          precio: usd(j ? 189000 : 158000),
        } satisfies Item;
      }),
    })),
    inicial: 'D2A',
    acciones: ['Recorrer en 360°', 'Ver el modelo 3D'],
  },
  {
    id: 'unico',
    label: 'Proyecto único',
    title: 'Una obra para mostrar, sin vender nada',
    copy: 'Escuela, museo, oficinas o un interiorismo: pisos y espacios con recorrido 360°, sin precios ni formulario.',
    puntos: ['Modo “Solo para mostrar”', 'Pisos y espacios con recorrido 360°', 'Para presentar un proyecto antes de salir a vender'],
    forma: 'unico',
    filas: [
      { label: '2', items: [
        { id: 'terraza', corto: 'Terraza', nombre: 'Terraza verde', detalle: '240 m², recorrido 360°', ancho: 3 },
        { id: 'taller', corto: 'Taller', nombre: 'Taller de arte', detalle: '95 m², recorrido 360°', ancho: 2 },
      ] },
      { label: '1', items: [
        { id: 'aulas', corto: 'Aulas', nombre: 'Aulas', detalle: '6 aulas de 48 m², recorrido 360°', ancho: 3 },
        { id: 'lab', corto: 'Laboratorio', nombre: 'Laboratorio', detalle: '70 m², recorrido 360°', ancho: 2 },
      ] },
      { label: 'PB', items: [
        { id: 'hall', corto: 'Hall', nombre: 'Hall de acceso', detalle: '110 m², recorrido 360°', ancho: 2 },
        { id: 'biblio', corto: 'Biblioteca', nombre: 'Biblioteca', detalle: '180 m², doble altura, recorrido 360°', ancho: 3 },
      ] },
    ],
    inicial: 'biblio',
    acciones: ['Recorrer en 360°', 'Ver la ficha del proyecto'],
  },
];

const ESTADO_LABEL: Record<Estado, string> = { disponible: 'Disponible', reservada: 'Reservada', vendida: 'Vendida' };
const ESTADO_CELDA: Record<Estado, string> = {
  disponible: 'bg-brand-300 text-brand-900 hover:bg-brand-400',
  reservada: 'bg-[#968676]/70 text-white hover:bg-[#a89685]',
  vendida: 'bg-[#E4E8E3] text-[#878D89] hover:bg-[#D9DED8]',
};
const ESTADO_CHIP: Record<Estado, string> = {
  disponible: 'bg-brand-100 text-brand-700',
  reservada: 'bg-[#F0E9E2] text-[#6E5B4B]',
  vendida: 'bg-[#ECEFEA] text-[#5C625E]',
};

export default function LandingTypes() {
  const demo = demoHref();
  const [tipoId, setTipoId] = useState(TIPOS[0].id);
  const tipo = TIPOS.find((t) => t.id === tipoId) ?? TIPOS[0];
  const [elegidos, setElegidos] = useState<Record<string, string>>({});
  const elegidoId = elegidos[tipo.id] ?? tipo.inicial;
  const todos = tipo.filas.flatMap((f) => f.items);
  const item = todos.find((it) => it.id === elegidoId) ?? todos[0];
  const elegir = (id: string) => setElegidos((prev) => ({ ...prev, [tipo.id]: id }));

  return (
    <section id="tipos" className="border-t border-[#DFE3DE] py-16 md:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col gap-10">
        <div className="grid lg:grid-cols-[1.1fr_.9fr] gap-6 lg:gap-16 items-end">
          <h2 className="font-display text-3xl md:text-[44px] font-extrabold tracking-tight text-[#1B1E1C] leading-[1.06] text-balance">
            Cada tipo de desarrollo se muestra a su manera.
          </h2>
          <p className="text-[#5C625E] text-base md:text-[17px] leading-relaxed">
            Un loteo no se vende como una torre. Elegí el tipo y tocá el plano: así lo ve el comprador.
          </p>
        </div>

        <div role="tablist" aria-label="Tipo de desarrollo" className="flex flex-wrap gap-1.5 p-1 border border-[#DFE3DE] rounded-2xl sm:rounded-full bg-[#F5F6F3] self-start">
          {TIPOS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tipo-tab-${t.id}`}
              aria-selected={t.id === tipo.id}
              aria-controls="tipo-panel"
              onClick={() => setTipoId(t.id)}
              className={`rounded-full px-4 py-2 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-600 ${
                t.id === tipo.id ? 'bg-brand-700 text-white' : 'text-[#5C625E] hover:text-[#1B1E1C]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div
          id="tipo-panel"
          role="tabpanel"
          aria-labelledby={`tipo-tab-${tipo.id}`}
          className="grid lg:grid-cols-[1.25fr_.75fr] gap-6 rounded-[22px] border border-[#DFE3DE] bg-white p-4 sm:p-6 md:p-8"
        >
          <div className="flex flex-col justify-center gap-5 min-w-0">
            <Plano tipo={tipo} elegidoId={item.id} onElegir={elegir} />
            {tipo.forma !== 'unico' && (
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-[12.5px] text-[#5C625E]">
                {(Object.keys(ESTADO_LABEL) as Estado[]).map((e) => (
                  <span key={e} className="flex items-center gap-2">
                    <span className={`w-3 h-3 rounded-[4px] ${ESTADO_CELDA[e].split(' ')[0]}`} />
                    {ESTADO_LABEL[e]}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-6">
            {/* Ficha de lo elegido: lo que vería el comprador al tocarlo. */}
            <div aria-live="polite" className="rounded-[16px] border border-[#DFE3DE] bg-white p-5 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <span className="font-display text-xl font-bold text-[#1B1E1C] leading-tight">{item.nombre}</span>
                {item.estado && (
                  <span className={`rounded-full px-2.5 py-0.5 text-[12px] whitespace-nowrap ${ESTADO_CHIP[item.estado]}`}>
                    {ESTADO_LABEL[item.estado]}
                  </span>
                )}
              </div>
              <span className="text-[14px] text-[#5C625E]">{item.detalle}</span>
              {item.precio && item.estado !== 'vendida' && (
                <span className="font-display text-2xl font-extrabold text-[#1B1E1C] tracking-tight">{item.precio}</span>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {tipo.acciones.map((a, i) => (
                  <span key={a} className="flex items-center gap-1.5 rounded-lg border border-[#C5CCC6] px-3 py-1.5 text-[13px] text-[#2F3431]">
                    {i === 0 ? <Eye className="w-3.5 h-3.5" /> : <Compass className="w-3.5 h-3.5" />}
                    {a}
                  </span>
                ))}
                {item.estado && item.estado !== 'vendida' && (
                  <span className="flex items-center gap-1.5 rounded-lg bg-brand-700 text-white px-3 py-1.5 text-[13px] font-medium">
                    <MessageCircle className="w-3.5 h-3.5" />
                    Consultar
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <h3 className="font-display text-xl font-bold text-[#1B1E1C]">{tipo.title}</h3>
              <p className="text-[14.5px] leading-relaxed text-[#5C625E]">{tipo.copy}</p>
              <ul className="flex flex-col">
                {tipo.puntos.map((p) => (
                  <li key={p} className="py-2.5 border-t border-[#DFE3DE] text-[14px] text-[#2F3431]">
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3">
          <p className="text-[14px] text-[#878D89]">
            Cualquier tipo puede publicarse “Para vender”, con precios, estados y consultas, o “Solo para mostrar”.
          </p>
          {demo && (
            <a href={demo} target="_blank" rel="noopener" className="text-[14.5px] font-medium text-brand-700 underline underline-offset-4 hover:text-brand-900">
              Abrir un proyecto de ejemplo completo
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

function Plano({ tipo, elegidoId, onElegir }: { tipo: Tipo; elegidoId: string; onElegir: (id: string) => void }) {
  const celda = (it: Item, extra = '') => {
    const activo = it.id === elegidoId;
    const color = it.estado ? ESTADO_CELDA[it.estado] : 'bg-brand-100 text-brand-800 hover:bg-brand-200';
    return (
      <button
        key={it.id}
        type="button"
        onClick={() => onElegir(it.id)}
        aria-pressed={activo}
        aria-label={`${it.nombre}${it.estado ? `, ${ESTADO_LABEL[it.estado].toLowerCase()}` : ''}`}
        style={it.ancho ? { flexGrow: it.ancho, flexBasis: 0 } : undefined}
        className={`min-w-0 rounded-md text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1B1E1C] ${color} ${
          activo ? 'ring-2 ring-[#1B1E1C] ring-offset-2 ring-offset-white' : ''
        } ${extra}`}
      >
        <span className="truncate block px-1">{it.corto}</span>
      </button>
    );
  };

  if (tipo.forma === 'torre') {
    return (
      <div className="mx-auto w-full max-w-[440px] flex flex-col">
        <div className="h-3 mx-6 rounded-t-md bg-[#ECEFEA]" />
        <div className="rounded-t-lg border border-[#DFE3DE] bg-[#F5F6F3] p-2.5 flex flex-col gap-1.5">
          {tipo.filas.map((f) => (
            <div key={f.label} className="grid grid-cols-[26px_repeat(4,1fr)] gap-1.5 items-stretch">
              <span className="text-[11.5px] text-[#878D89] self-center text-center">{f.label}</span>
              {f.items.map((it) => celda(it, 'h-8 sm:h-9'))}
            </div>
          ))}
          <div className="grid grid-cols-[26px_1fr] gap-1.5">
            <span className="text-[11.5px] text-[#878D89] self-center text-center">PB</span>
            <span className="h-9 rounded-md border border-dashed border-[#C5CCC6] text-[12px] text-[#878D89] flex items-center justify-center">
              Hall y amenities
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (tipo.forma === 'loteo') {
    const [norte, sur] = tipo.filas;
    return (
      <div className="flex flex-col gap-2 py-4">
        <div className="flex gap-1.5 h-24 sm:h-28">{norte.items.map((it) => celda(it))}</div>
        <div className="h-9 rounded-md bg-[#ECEFEA] border border-[#DFE3DE] flex items-center px-3 text-[12px] text-[#878D89]">
          Calle interna
        </div>
        <div className="flex gap-1.5 h-24 sm:h-28">{sur.items.map((it) => celda(it))}</div>
      </div>
    );
  }

  if (tipo.forma === 'casas') {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4">
        {tipo.filas.map((f) => (
          <div key={f.label} className="flex flex-col items-stretch gap-0">
            <div className="h-10 mx-1 bg-[#D9DED8] [clip-path:polygon(50%_0,100%_100%,0_100%)]" />
            <div className="grid grid-cols-2 gap-1 p-1 border border-[#DFE3DE] border-t-0 rounded-b-md bg-[#F5F6F3]">
              {f.items.map((it) => celda(it, 'h-20 sm:h-24'))}
            </div>
            <span className="text-[12px] text-[#878D89] text-center pt-2">{f.label}</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[520px] rounded-lg border border-[#DFE3DE] bg-[#F5F6F3] p-2.5 flex flex-col gap-1.5">
      {tipo.filas.map((f) => (
        <div key={f.label} className="grid grid-cols-[26px_1fr] gap-1.5">
          <span className="text-[11.5px] text-[#878D89] self-center text-center">{f.label}</span>
          <div className="flex gap-1.5 h-14 sm:h-16">{f.items.map((it) => celda(it))}</div>
        </div>
      ))}
    </div>
  );
}

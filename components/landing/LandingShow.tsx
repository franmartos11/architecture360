import Image from 'next/image';
import Reveal from '@/components/ui/Reveal';

// El camino del comprador por el sitio de un proyecto, en el orden en que lo
// hace. Es una secuencia real (por eso va numerada).
const PASOS = [
  {
    title: 'Llega al proyecto',
    copy: 'Vista aérea con cada torre marcada y un mapa con lo que hay cerca: colegios, comercios, transporte.',
    image: '/aerial/view-1.png',
    alt: 'Vista aérea del proyecto con sus torres',
  },
  {
    title: 'Elige su unidad',
    copy: 'Del masterplan al piso y del piso a la unidad, con lo disponible marcado y las fotos de la vista según la orientación.',
    image: '/floorplans/floor-1-render.png',
    alt: 'Planta de un piso con las unidades marcadas',
  },
  {
    title: 'La recorre por dentro',
    copy: 'Recorrido 360° ambiente por ambiente, con un plano que le muestra dónde está y la luz según el norte real.',
    image: '/tours/sample-pano-2.png',
    alt: 'Recorrido 360° de un ambiente de la unidad',
  },
] as const;

const PLAN = [
  { label: 'Anticipo (30 %)', value: 'USD 29.400' },
  { label: '36 cuotas, ajuste CAC', value: 'USD 1.361' },
  { label: 'Saldo (20 %)', value: 'USD 19.600' },
];

export default function LandingShow() {
  return (
    <section id="producto" className="border-t border-[#DFE3DE] bg-[#ECEFEA] py-16 md:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col gap-12">
        <div className="grid lg:grid-cols-[1.1fr_.9fr] gap-6 lg:gap-16 items-end">
          <h2 className="font-display text-3xl md:text-[44px] font-extrabold tracking-tight text-[#1B1E1C] leading-[1.06] text-balance">
            Una nueva forma de mostrar un desarrollo.
          </h2>
          <p className="text-[#5C625E] text-base md:text-[17px] leading-relaxed">
            Cada proyecto tiene su propio sitio, con tus colores y tu tipografía, en castellano y en inglés. El
            comprador lo explora solo, a su ritmo, y llega a la consulta sabiendo lo que quiere.
          </p>
        </div>

        <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-10">
          {PASOS.map((p, i) => (
            <li key={p.title} className="flex flex-col gap-4">
              <Reveal delay={i * 0.05}>
                <Image
                  src={p.image}
                  alt={p.alt}
                  width={640}
                  height={800}
                  className="w-full aspect-[4/5] object-cover rounded-[16px] border border-[#DFE3DE]"
                />
              </Reveal>
              <Paso n={i + 1} title={p.title} copy={p.copy} />
            </li>
          ))}

          <li className="flex flex-col gap-4">
            <Reveal delay={0.15} className="aspect-[4/5] rounded-[16px] border border-[#DFE3DE] bg-white p-5 flex flex-col justify-between">
              <div className="flex flex-col gap-1">
                <span className="font-display text-lg font-bold text-[#1B1E1C]">Unidad 4B</span>
                <span className="font-display text-[26px] font-extrabold text-[#1B1E1C] tracking-tight">USD 98.000</span>
              </div>
              <dl className="flex flex-col gap-2.5 border-t border-[#DFE3DE] pt-4">
                {PLAN.map((row) => (
                  <div key={row.label} className="flex items-baseline justify-between gap-3">
                    <dt className="text-[13px] text-[#5C625E]">{row.label}</dt>
                    <dd className="text-[14px] font-medium text-[#1B1E1C] tabular-nums">{row.value}</dd>
                  </div>
                ))}
              </dl>
              <span className="self-start rounded-lg bg-brand-700 text-white text-[13.5px] font-medium px-3.5 py-2">
                Descargar ficha PDF
              </span>
            </Reveal>
            <Paso
              n={4}
              title="Decide y consulta"
              copy="La ficha con planos y precio del día, el plan de pagos calculado para esa unidad y la consulta a un toque."
            />
          </li>
        </ol>
      </div>
    </section>
  );
}

function Paso({ n, title, copy }: { n: number; title: string; copy: string }) {
  return (
    <div className="grid grid-cols-[28px_1fr] gap-3">
      <span className="font-display text-lg font-extrabold text-brand-500 leading-tight">{n}</span>
      <div className="flex flex-col gap-1.5">
        <h3 className="font-display text-[18px] font-bold text-[#1B1E1C] leading-tight">{title}</h3>
        <p className="text-[14.5px] leading-relaxed text-[#5C625E]">{copy}</p>
      </div>
    </div>
  );
}

import Image from 'next/image';
import Reveal from '@/components/ui/Reveal';

const PUNTOS = [
  {
    title: 'Recorrido 360° del proyecto',
    copy: 'El comprador camina el proyecto ambiente por ambiente, con un plano chico que le muestra dónde está parado.',
  },
  {
    title: 'Masterplan, plantas y vista por piso',
    copy: 'Cada unidad se elige desde el plano, con las fotos de la vista según el piso y la orientación.',
  },
  {
    title: 'Precios y disponibilidad al día',
    copy: 'Cambiás una unidad en el panel y se actualizan el sitio, la ficha en PDF y lo que contesta el asistente.',
  },
  {
    title: 'En castellano y en inglés',
    copy: 'La IA traduce el contenido del proyecto y vos lo revisás antes de publicarlo.',
  },
];

export default function LandingShow() {
  return (
    <section id="producto" className="border-t border-white/10 py-16 md:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto grid lg:grid-cols-[1fr_1fr] gap-12 lg:gap-16 items-center">
        <Reveal className="grid grid-cols-6 grid-rows-[auto_auto] gap-3 order-2 lg:order-1">
          <Image
            src="/tours/sample-pano.png"
            alt="Recorrido 360° de un ambiente del proyecto"
            width={1024}
            height={640}
            className="col-span-6 w-full aspect-[16/9] object-cover rounded-[18px] border border-white/10"
          />
          <Image
            src="/floorplans/floor-1-render.png"
            alt="Planta de un piso con las unidades disponibles"
            width={600}
            height={600}
            className="col-span-3 w-full aspect-square object-cover rounded-[14px] border border-white/10"
          />
          <Image
            src="/aerial/view-1.png"
            alt="Vista aérea del proyecto"
            width={600}
            height={600}
            className="col-span-3 w-full aspect-square object-cover rounded-[14px] border border-white/10"
          />
        </Reveal>

        <div className="flex flex-col gap-8 order-1 lg:order-2">
          <div className="flex flex-col gap-4">
            <h2 className="font-display text-3xl md:text-[44px] font-extrabold tracking-tight text-white leading-[1.06] text-balance">
              Un sitio por proyecto, que se mantiene solo.
            </h2>
            <p className="text-white/60 text-base md:text-[17px] leading-relaxed max-w-xl">
              Cargás el proyecto una vez y Atrium arma el sitio con los colores y la tipografía de tu marca. Nadie
              vuelve a mandar el PDF de hace tres meses.
            </p>
          </div>

          <dl className="grid sm:grid-cols-2 gap-x-8 gap-y-6">
            {PUNTOS.map((p) => (
              <div key={p.title} className="flex flex-col gap-1.5 border-t border-white/10 pt-4">
                <dt className="font-display text-[17px] font-bold text-white">{p.title}</dt>
                <dd className="text-[14.5px] leading-relaxed text-white/55">{p.copy}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

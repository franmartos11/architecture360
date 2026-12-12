import Image from 'next/image';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import { Compass, MessageCircle } from 'lucide-react';
import { whatsappVentasHref } from '@/lib/landing';

// El dolor de la desarrolladora es vender a alguien que no puede ir a ver
// el proyecto: porque está en pozo o en obra, o porque vive en otro lado.
// El hero lo pone en palabras y muestra la respuesta: el comprador ya está
// adentro de la unidad 4B (la misma que aparece en la demo, en el chat del
// asistente y en el plan de pagos más abajo).
export default function LandingHero({ demo }: { demo: string | null }) {
  const ventas = whatsappVentasHref();
  return (
    <section id="top" className="relative min-h-[100dvh] flex flex-col justify-center pt-24 pb-14 md:pt-28 px-4 sm:px-6 lg:px-8 overflow-hidden">
      <div className="w-full max-w-7xl mx-auto grid lg:grid-cols-[.95fr_1.05fr] gap-14 lg:gap-14 items-center">
        <div className="flex flex-col gap-7">
          <h1 className="font-display text-[40px] sm:text-5xl lg:text-[62px] font-extrabold tracking-tight text-[#1B1E1C] leading-[1.02] text-balance">
            Vendé tu desarrollo sin que el comprador tenga que ir a verlo.
          </h1>

          <p className="text-[#5C625E] text-base md:text-lg leading-relaxed max-w-[34rem]">
            En pozo, en obra o terminado, el comprador elige su unidad en el plano y la recorre en 360° desde donde
            esté. Un asistente con IA atiende cada consulta al instante y te pasa al comprador listo para avanzar.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/admin/signup"
              className="px-6 py-3.5 rounded-[10px] bg-brand-700 text-white text-[15px] font-medium hover:bg-brand-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              Probar 30 días gratis
            </Link>
            {ventas && (
              <a href={ventas} target="_blank" rel="noopener noreferrer" className="px-6 py-3.5 rounded-[10px] border border-[#C5CCC6] text-[#1B1E1C] text-[15px] font-medium hover:bg-[#1B1E1C]/[0.04] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                Hablar con ventas
              </a>
            )}
            {demo ? (
              <a href={demo} target="_blank" rel="noopener" className="px-6 py-3.5 rounded-[10px] border border-[#C5CCC6] text-[#1B1E1C] text-[15px] font-medium hover:bg-[#1B1E1C]/[0.04] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                Ver un proyecto de ejemplo
              </a>
            ) : (
              <a href="#tipos" className="px-6 py-3.5 rounded-[10px] border border-[#C5CCC6] text-[#1B1E1C] text-[15px] font-medium hover:bg-[#1B1E1C]/[0.04] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
                Probar la demo
              </a>
            )}
          </div>

          <p className="text-sm text-[#878D89] max-w-md">
            Para edificios, loteos, dúplex, casas y proyectos únicos.
            {ventas && (
              <>
                {' '}¿Preferís hablar con alguien?{' '}
                <a href={ventas} target="_blank" rel="noopener" className="text-brand-700 underline underline-offset-2 hover:text-brand-900">
                  Escribinos por WhatsApp
                </a>
                .
              </>
            )}
          </p>
        </div>

        {/* El comprador adentro de la unidad, con lo que ve en el recorrido. */}
        <div className="relative">
          <div className="relative rounded-[22px] overflow-hidden border border-[#DFE3DE] shadow-[0_30px_70px_-35px_rgba(27,30,28,0.3)]">
            <Image
              src="/tours/sample-pano.png"
              alt="Recorrido 360° del living de la unidad 4B, tal como lo ve el comprador en el sitio del proyecto"
              width={1400}
              height={1050}
              priority
              className="w-full aspect-[4/3] object-cover"
            />

            <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-3">
              <span className="rounded-full bg-black/45 backdrop-blur-md border border-white/15 px-3.5 py-1.5 text-[13px] text-white">
                Unidad 4B, living
              </span>
              <span className="hidden sm:flex items-center gap-1.5 rounded-full bg-black/45 backdrop-blur-md border border-white/15 px-3 py-1.5 text-[12.5px] text-white/85">
                <Compass className="w-3.5 h-3.5" />
                Balcón al norte
              </span>
            </div>

            <div className="absolute left-3.5 bottom-3.5 hidden sm:block w-[120px] rounded-xl overflow-hidden border border-white/20 bg-black/40 backdrop-blur-md">
              <Image
                src="/floorplans/floor-1-render.png"
                alt=""
                width={240}
                height={240}
                className="w-full aspect-square object-cover opacity-90"
              />
              <span className="absolute left-[46%] top-[40%] w-3 h-3 rounded-full bg-brand-300 ring-4 ring-brand-300/30" />
            </div>
          </div>

          <div className="relative sm:absolute sm:-bottom-8 sm:-right-3 xl:-right-6 mt-4 sm:mt-0 sm:w-[300px] rounded-[16px] border border-[#DFE3DE] bg-white backdrop-blur-md p-4.5 flex flex-col gap-3 shadow-[0_24px_50px_-28px_rgba(27,30,28,0.35)]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-display text-lg font-bold text-[#1B1E1C]">4B</span>
              <span className="rounded-full bg-brand-100 text-brand-700 px-2.5 py-0.5 text-[12px]">Disponible</span>
            </div>
            <span className="text-[13.5px] text-[#5C625E]">2 ambientes, 52 m², 4.º piso</span>
            <div className="flex items-baseline justify-between gap-3 border-t border-[#DFE3DE] pt-3">
              <span className="font-display text-xl font-extrabold text-[#1B1E1C] tracking-tight">USD 98.000</span>
              <span className="flex items-center gap-1.5 text-[13px] text-brand-700">
                <MessageCircle className="w-3.5 h-3.5" />
                Consultar
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

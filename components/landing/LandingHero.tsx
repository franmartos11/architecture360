import Image from 'next/image';
import type { CSSProperties } from 'react';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import { FileText, CalendarCheck } from 'lucide-react';

// La conversación del hero es la escena que define al producto: alguien
// escribe de noche, el asistente contesta con datos del proyecto, manda la
// ficha, explica el plan de pagos y agenda la visita. Se reproduce una sola
// vez al cargar (lp-chat-in en globals.css; sin movimiento si el usuario
// lo pidió).
type Msg =
  | { from: 'cliente' | 'asistente'; text: string; hora?: string }
  | { from: 'archivo'; text: string }
  | { from: 'aviso'; text: string };

const CONVERSACION: Msg[] = [
  { from: 'cliente', text: 'Hola! Vi el proyecto en el sitio. ¿Les queda algún 2 ambientes con balcón?', hora: '23:41' },
  { from: 'asistente', text: 'Hola, sí. Quedan tres: en el 4.º y en el 6.º piso. El 4B tiene 52 m² y el balcón da al norte. Te paso la ficha.' },
  { from: 'archivo', text: 'Ficha unidad 4B.pdf' },
  { from: 'cliente', text: '¿Se puede pagar en cuotas?' },
  { from: 'asistente', text: 'Sí: 30 % de anticipo y 36 cuotas ajustadas por CAC. ¿Querés verlo en persona? Hay lugar el sábado a las 11.' },
  { from: 'cliente', text: 'Dale, el sábado.' },
  { from: 'aviso', text: 'Visita agendada: sábado, 11 h' },
];

export default function LandingHero() {
  return (
    <section id="top" className="relative min-h-[100dvh] flex flex-col justify-center pt-24 pb-14 md:pt-28 px-4 sm:px-6 lg:px-8 overflow-hidden">
      <div className="w-full max-w-7xl mx-auto grid lg:grid-cols-[1.05fr_.95fr] gap-14 lg:gap-16 items-center">
        <div className="flex flex-col gap-7">
          <h1 className="font-display text-[40px] sm:text-5xl lg:text-[60px] font-extrabold tracking-tight text-white leading-[1.02] text-balance">
            Que ninguna consulta de tu proyecto quede sin respuesta.
          </h1>

          <p className="text-white/65 text-base md:text-lg leading-relaxed max-w-[34rem]">
            Atrium arma el sitio de cada proyecto, con recorrido 360°, plantas, precios y disponibilidad al día, y
            le suma un asistente con IA que contesta por WhatsApp y en la web, manda la ficha de la unidad y agenda
            visitas. Tu equipo ve cada consulta en un solo tablero.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/admin/signup"
              className="px-6 py-3.5 rounded-[10px] bg-white text-stone-900 text-[15px] font-medium hover:bg-white/90 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300"
            >
              Pedir acceso
            </Link>
            <a
              href="#como-funciona"
              className="px-6 py-3.5 rounded-[10px] border border-white/20 text-white text-[15px] font-medium hover:bg-white/5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300"
            >
              Ver cómo funciona
            </a>
          </div>

          <p className="text-sm text-white/45 max-w-md">
            Para desarrolladoras con proyectos en pozo, en obra o terminados.
          </p>
        </div>

        <div className="relative mx-auto w-full max-w-[460px] lg:max-w-none">
          {/* El proyecto de fondo, la conversación adelante. */}
          <div className="absolute -top-6 -right-4 sm:-right-10 w-[78%] rounded-[20px] overflow-hidden border border-white/10 opacity-70">
            <Image
              src="/masterplan/render-exterior.png"
              alt=""
              width={1024}
              height={1024}
              priority
              className="w-full aspect-[4/5] object-cover"
            />
          </div>

          <div
            className="relative w-[92%] sm:w-[82%] rounded-[22px] border border-white/12 bg-[#151816]/95 backdrop-blur-md shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] overflow-hidden"
            role="img"
            aria-label="Ejemplo de conversación: una persona pregunta de noche por un departamento de 2 ambientes, el asistente le manda la ficha, le explica el plan de cuotas y le agenda una visita para el sábado."
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10 bg-white/[0.03]">
              <div className="w-8 h-8 rounded-full bg-brand-400 flex items-center justify-center text-brand-900 font-display font-bold text-sm">
                A
              </div>
              <div className="flex flex-col leading-tight">
                <span className="text-sm font-medium text-white">Asistente del proyecto</span>
                <span className="text-xs text-brand-300">en línea</span>
              </div>
            </div>

            <ol className="flex flex-col gap-2 p-4 text-[13.5px] leading-snug" aria-hidden="true">
              {CONVERSACION.map((m, i) => {
                const style = { '--lp-d': `${0.35 + i * 0.55}s` } as CSSProperties;
                if (m.from === 'archivo') {
                  return (
                    <li key={i} style={style} className="lp-chat-in self-end flex items-center gap-2.5 rounded-xl rounded-tr-sm bg-brand-700 border border-brand-500/40 px-3 py-2.5 text-white/90">
                      <FileText className="w-4 h-4 text-brand-200 shrink-0" />
                      {m.text}
                    </li>
                  );
                }
                if (m.from === 'aviso') {
                  return (
                    <li key={i} style={style} className="lp-chat-in self-center mt-1 flex items-center gap-2 rounded-full bg-brand-300 text-brand-900 px-3.5 py-1.5 text-[12.5px] font-medium">
                      <CalendarCheck className="w-3.5 h-3.5" />
                      {m.text}
                    </li>
                  );
                }
                const esCliente = m.from === 'cliente';
                return (
                  <li
                    key={i}
                    style={style}
                    className={`lp-chat-in max-w-[85%] px-3 py-2 rounded-xl ${
                      esCliente
                        ? 'self-start rounded-tl-sm bg-white/[0.08] text-white/90'
                        : 'self-end rounded-tr-sm bg-brand-700 text-white/95'
                    }`}
                  >
                    {m.text}
                    {m.hora && <span className="block text-right text-[10.5px] text-white/40 mt-1">{m.hora}</span>}
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}

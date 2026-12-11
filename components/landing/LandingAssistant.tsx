import type { CSSProperties } from 'react';
import Reveal from '@/components/ui/Reveal';
import { FileText, CalendarCheck, Mic, Flame, MessageCircle } from 'lucide-react';
import { demoHref } from '@/lib/landing';

// El asistente con IA como vendedor de primera línea. Todo lo que se cuenta
// acá lo hace el bot hoy (lib/whatsapp-bot): buscar_unidades, enviar_imagenes
// y enviar_material, simular_financiacion, ver_horarios_visita y
// agendar_visita, avisar_vendedor con calificación, seguimiento automático
// (una vez, de 10 a 20 h), transcripción de audios, modo humano, simulador y
// métricas. Ojo: el bot no presiona con preguntas de cierre (ver ia/prompt.ts),
// por eso el texto habla de atender y pasar al comprador listo, no de "cerrar".

// La venta en el orden en que pasa: es una secuencia real, va numerada.
const PASOS = [
  {
    title: 'Responde al instante',
    copy: 'De día y de noche, por WhatsApp o en el chat del sitio. Entiende audios y fotos.',
  },
  {
    title: 'Recomienda unidades',
    copy: 'Busca entre las disponibles según ambientes, dormitorios y presupuesto, y propone las que encajan.',
  },
  {
    title: 'Muestra y hace números',
    copy: 'Manda fotos, planos, el plano 3D y la ficha PDF, y calcula las cuotas exactas de cada unidad con tus planes de pago.',
  },
  {
    title: 'Agenda la visita',
    copy: 'Ofrece los horarios libres, presencial o por videollamada, y la deja en el calendario del equipo.',
  },
  {
    title: 'Te pasa al comprador calificado',
    copy: 'Te avisa por WhatsApp con un resumen: qué busca, presupuesto, plazo y si está frío, tibio o caliente.',
  },
  {
    title: 'Retoma a los que se enfrían',
    copy: 'Si alguien interesado deja de contestar, le escribe una vez para retomar, en horario comercial.',
  },
];

const CONTROL = [
  {
    title: 'Tomás la charla cuando quieras',
    copy: 'Desde el panel o desde tu WhatsApp. Mientras un vendedor atiende, el asistente no se mete.',
  },
  {
    title: 'Lo probás antes de prenderlo',
    copy: 'Un simulador para hacerle las preguntas de tus compradores y ver qué contesta.',
  },
  {
    title: 'Te dice lo que no sabe',
    copy: 'No inventa: las preguntas que no pudo responder quedan en el panel para que sumes la información.',
  },
  {
    title: 'Medís lo que vende',
    copy: 'Conversaciones, consultas calificadas, visitas agendadas y realizadas, y cuántas charlas terminan en consulta.',
  },
];

type Msg =
  | { from: 'cliente' | 'asistente'; text: string; hora?: string }
  | { from: 'audio'; text: string }
  | { from: 'archivo'; text: string }
  | { from: 'aviso'; text: string };

// Una consulta de noche por la 4B (la del hero y la demo). Se anima al llegar
// scrolleando (lp-chat-in en globals.css).
const CONVERSACION: Msg[] = [
  { from: 'cliente', text: 'Hola! Busco un 2 ambientes con balcón, hasta 100 mil dólares.', hora: '23:41' },
  { from: 'asistente', text: 'Hola, tengo varios. El que mejor encaja es la 4B: 52 m², balcón al norte, USD 98.000. Te paso la ficha.' },
  { from: 'archivo', text: 'Ficha unidad 4B.pdf' },
  { from: 'audio', text: '¿Y se puede pagar en cuotas?' },
  { from: 'asistente', text: 'Sí. Con el plan en 36 cuotas: USD 29.400 de anticipo y 36 cuotas de USD 1.361, ajustadas por CAC. ¿Querés verla? Tengo el sábado a las 11 o el lunes a las 18.' },
  { from: 'cliente', text: 'Sábado a las 11.' },
  { from: 'aviso', text: 'Visita agendada: sábado, 11 h' },
];

export default function LandingAssistant() {
  const probar = demoHref(true);
  return (
    <section id="asistente" className="border-t border-[#DFE3DE] bg-[#ECEFEA] py-16 md:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col gap-16">
        <div className="grid lg:grid-cols-[1.1fr_.9fr] gap-12 lg:gap-16 items-start">
          <div className="flex flex-col gap-8">
            <div className="flex flex-col gap-4">
              <h2 className="font-display text-3xl md:text-[44px] font-extrabold tracking-tight text-[#1B1E1C] leading-[1.06] text-balance">
                Un asistente con IA que atiende, recomienda y vende.
              </h2>
              <p className="text-[#5C625E] text-base md:text-[17px] leading-relaxed max-w-xl">
                Atiende cada consulta con los datos reales del proyecto: unidades, precios, amenidades y planes de
                pago. Hace la primera parte de la venta y te pasa al comprador listo para avanzar, a cualquier hora.
              </p>
              {probar && (
                <a
                  href={probar}
                  target="_blank"
                  rel="noopener"
                  className="self-start mt-2 flex items-center gap-2 px-5 py-3 rounded-[10px] bg-brand-700 text-white text-[15px] font-medium hover:bg-brand-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                >
                  <MessageCircle className="w-4 h-4" />
                  Probá el asistente
                </a>
              )}
            </div>

            <ol className="flex flex-col">
              {PASOS.map((p, i) => (
                <li key={p.title} className="grid grid-cols-[32px_1fr] gap-x-4 py-4 border-t border-[#DFE3DE] last:border-b">
                  <span className="font-display text-lg font-extrabold text-brand-500 leading-tight">{i + 1}</span>
                  <div className="flex flex-col gap-1">
                    <span className="font-display text-[17px] font-bold text-[#1B1E1C]">{p.title}</span>
                    <span className="text-[14.5px] leading-relaxed text-[#5C625E]">{p.copy}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex flex-col gap-4">
            <Reveal>
              <Chat />
            </Reveal>
            <AvisoVendedor />
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <h3 className="font-display text-2xl md:text-[28px] font-bold tracking-tight text-[#1B1E1C]">
            Vos seguís teniendo el control.
          </h3>
          <dl className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-6">
            {CONTROL.map((c) => (
              <div key={c.title} className="flex flex-col gap-1.5 border-t border-[#DFE3DE] pt-4">
                <dt className="font-display text-[16.5px] font-bold text-[#1B1E1C]">{c.title}</dt>
                <dd className="text-[14.5px] leading-relaxed text-[#5C625E]">{c.copy}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

function Chat() {
  return (
    <div
      className="rounded-[22px] border border-[#DFE3DE] bg-white shadow-[0_30px_70px_-35px_rgba(27,30,28,0.3)] overflow-hidden"
      role="img"
      aria-label="Ejemplo de conversación: una persona busca de noche un 2 ambientes con balcón; el asistente le recomienda la unidad 4B, le manda la ficha, responde un audio con el cálculo de cuotas y le agenda una visita para el sábado."
    >
      <div className="flex items-center gap-3 px-4 py-3 border-b border-[#DFE3DE] bg-[#F5F6F3]">
        <div className="w-8 h-8 rounded-full bg-brand-400 flex items-center justify-center text-brand-900 font-display font-bold text-sm">
          A
        </div>
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-medium text-[#1B1E1C]">Asistente del proyecto</span>
          <span className="text-xs text-brand-600">en línea</span>
        </div>
      </div>

      <ol className="flex flex-col gap-2 p-4 text-[13.5px] leading-snug" aria-hidden="true">
        {CONVERSACION.map((m, i) => {
          const style = { '--lp-d': `${0.25 + i * 0.5}s` } as CSSProperties;
          if (m.from === 'archivo') {
            return (
              <li key={i} style={style} className="lp-chat-in self-end flex items-center gap-2.5 rounded-xl rounded-tr-sm bg-brand-700 border border-brand-500/40 px-3 py-2.5 text-white/90">
                <FileText className="w-4 h-4 text-brand-200 shrink-0" />
                {m.text}
              </li>
            );
          }
          if (m.from === 'audio') {
            return (
              <li key={i} style={style} className="lp-chat-in self-start max-w-[85%] rounded-xl rounded-tl-sm bg-[#ECEFEA] px-3 py-2 flex flex-col gap-1.5">
                <span className="flex items-center gap-2 text-[#2F3431]">
                  <Mic className="w-4 h-4 text-brand-700" />
                  <span className="h-1 w-24 rounded-full bg-[#C5CCC6]" />
                  <span className="text-[11.5px] text-[#878D89]">0:06</span>
                </span>
                <span className="text-[12.5px] italic text-[#5C625E]">“{m.text}”</span>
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
                esCliente ? 'self-start rounded-tl-sm bg-[#ECEFEA] text-[#2F3431]' : 'self-end rounded-tr-sm bg-brand-700 text-white/95'
              }`}
            >
              {m.text}
              {m.hora && <span className="block text-right text-[10.5px] text-[#878D89] mt-1">{m.hora}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// Lo que le llega al vendedor cuando el asistente le pasa la consulta.
function AvisoVendedor() {
  const filas = [
    { k: 'Busca', v: '2 ambientes con balcón, para vivir' },
    { k: 'Presupuesto', v: 'Hasta USD 100.000, con financiación' },
    { k: 'Unidad', v: '4B' },
    { k: 'Visita', v: 'Sábado 11 h, presencial' },
  ];
  return (
    <Reveal delay={0.1} className="rounded-[18px] border border-[#DFE3DE] bg-white p-5 flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] text-[#878D89]">Le llega a tu vendedor</span>
        <span className="flex items-center gap-1.5 rounded-full bg-[#F0E9E2] text-[#6E5B4B] px-2.5 py-0.5 text-[12px] font-medium">
          <Flame className="w-3.5 h-3.5" />
          Caliente
        </span>
      </div>
      <span className="font-display text-lg font-bold text-[#1B1E1C]">Martina Ríos quiere visitar la 4B</span>
      <dl className="flex flex-col gap-2">
        {filas.map((f) => (
          <div key={f.k} className="grid grid-cols-[96px_1fr] gap-3 text-[13.5px]">
            <dt className="text-[#878D89]">{f.k}</dt>
            <dd className="text-[#2F3431]">{f.v}</dd>
          </div>
        ))}
      </dl>
    </Reveal>
  );
}

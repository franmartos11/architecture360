'use client';

import { useState } from 'react';
import Reveal from '@/components/ui/Reveal';
import Collapse from '@/components/ui/Collapse';

const FAQS = [
  {
    q: '¿El asistente puede inventar precios o condiciones?',
    a: 'Contesta con lo que cargaste: las unidades, los precios del día, las amenidades y los planes de pago. Si le preguntan algo que no está, no lo responde: lo deja en el panel para que completes la información.',
  },
  {
    q: '¿El asistente reemplaza a mis vendedores?',
    a: 'No: hace la primera atención, que es la que más tiempo lleva. Cuando alguien quiere visitar o avanzar, le avisa a tu vendedor con un resumen y la conversación completa. Si el vendedor contesta desde el WhatsApp del proyecto, el asistente deja de responder en esa charla.',
  },
  {
    q: '¿Uso el WhatsApp que ya tengo?',
    a: 'Sí. Conectás el número del proyecto escaneando un QR, como en WhatsApp Web. El asistente solo le escribe a quien le escribió antes, y desde el panel podés tomar cualquier conversación vos.',
  },
  {
    q: '¿Sirve para un loteo o para casas?',
    a: 'Sí. Al crear el proyecto elegís si es un edificio, un loteo, dúplex, una casa o un proyecto único, y el sitio se arma con lo que corresponde a cada uno: pisos y unidades, plano de subdivisión con lotes, o casas con sus ambientes.',
  },
  {
    q: '¿Necesito saber de web para armar el sitio?',
    a: 'No. Cargás el proyecto desde el panel y el sitio se arma solo. Los colores y la tipografía se eligen con vista previa, sin tocar código.',
  },
  {
    q: '¿Sirve si todavía no salgo a vender?',
    a: 'Sí. El proyecto se puede publicar como "Solo para mostrar", sin precios, disponibilidad ni formulario. Cuando salgas a vender lo pasás a "Para vender" y no se pierde nada.',
  },
  {
    q: '¿Cómo funciona la prueba gratis?',
    a: 'Creás tu cuenta y verificás tu WhatsApp. Tenés 30 días para probar Atrium con 1 proyecto, sin tarjeta. Al terminar la prueba el sitio queda fuera de línea y todo lo que cargaste queda guardado. Para seguir, hablás con nosotros.',
  },
  {
    q: '¿Cuántos proyectos puedo tener?',
    a: 'Cada empresa tiene un cupo de proyectos. Si necesitás más, lo pedís desde el panel.',
  },
];

export default function LandingFaq() {
  const [openIndex, setOpenIndex] = useState(0);

  return (
    <section id="preguntas" className="border-t border-[#DFE3DE]">
      <div className="max-w-7xl mx-auto py-16 md:py-24 px-4 sm:px-6 lg:px-8 grid md:grid-cols-[.7fr_1.3fr] gap-12">
        <Reveal className="flex flex-col gap-3">
          <h2 className="font-display text-3xl md:text-[44px] leading-[1.06] tracking-tight font-extrabold text-[#1B1E1C]">
            Lo que suelen preguntar antes de empezar.
          </h2>
        </Reveal>

        <div className="flex flex-col">
          {FAQS.map((faq, i) => {
            const isOpen = openIndex === i;
            return (
              <div key={faq.q} className="border-t border-[#DFE3DE]">
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? -1 : i)}
                  aria-expanded={isOpen}
                  aria-controls={`faq-${i}`}
                  className="w-full bg-transparent border-0 py-5 flex items-center justify-between gap-5 cursor-pointer text-left"
                >
                  <span className="font-display text-base md:text-[17px] font-semibold text-[#1B1E1C]">{faq.q}</span>
                  <span
                    className={`font-light text-xl text-brand-600 leading-none shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-45' : 'rotate-0'
                    }`}
                  >
                    +
                  </span>
                </button>
                <Collapse open={isOpen}>
                  <p id={`faq-${i}`} className="pb-5.5 text-[14.5px] leading-relaxed text-[#5C625E] max-w-2xl">{faq.a}</p>
                </Collapse>
              </div>
            );
          })}
          <div className="border-t border-[#DFE3DE]" />
        </div>
      </div>
    </section>
  );
}

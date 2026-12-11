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
    q: '¿Uso el WhatsApp que ya tengo?',
    a: 'Sí. Conectás el número del proyecto escaneando un QR, como en WhatsApp Web. El asistente solo le escribe a quien le escribió antes, y desde el panel podés tomar cualquier conversación vos.',
  },
  {
    q: '¿Necesito saber de web para armar el sitio?',
    a: 'No. Cargás el proyecto desde el panel y el sitio se arma solo. Los colores y la tipografía se eligen con vista previa, sin tocar código.',
  },
  {
    q: '¿Cómo sé qué inmobiliaria me trae cada cliente?',
    a: 'Creás un link por inmobiliaria y cada una comparte el suyo. Las visitas al sitio y las consultas quedan marcadas con el link por el que llegaron.',
  },
  {
    q: '¿Sirve si todavía no salgo a vender?',
    a: 'Sí. El proyecto se puede publicar como "Solo para mostrar", sin precios, disponibilidad ni formulario. Cuando salgas a vender lo pasás a "Para vender" y no se pierde nada.',
  },
  {
    q: '¿Cuántos proyectos puedo tener?',
    a: 'Cada empresa tiene un cupo de proyectos. Si necesitás más, lo pedís desde el panel.',
  },
];

export default function LandingFaq() {
  const [openIndex, setOpenIndex] = useState(0);

  return (
    <section id="preguntas" className="border-t border-white/10 bg-white/[0.02]">
      <div className="max-w-7xl mx-auto py-16 md:py-24 px-4 sm:px-6 lg:px-8 grid md:grid-cols-[.7fr_1.3fr] gap-12">
        <Reveal className="flex flex-col gap-3">
          <h2 className="font-display text-3xl md:text-[44px] leading-[1.06] tracking-tight font-extrabold text-white">
            Lo que suelen preguntar antes de empezar.
          </h2>
        </Reveal>

        <div className="flex flex-col">
          {FAQS.map((faq, i) => {
            const isOpen = openIndex === i;
            return (
              <div key={faq.q} className="border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? -1 : i)}
                  aria-expanded={isOpen}
                  aria-controls={`faq-${i}`}
                  className="w-full bg-transparent border-0 py-5 flex items-center justify-between gap-5 cursor-pointer text-left"
                >
                  <span className="font-display text-base md:text-[17px] font-semibold text-white">{faq.q}</span>
                  <span
                    className={`font-light text-xl text-brand-300 leading-none shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-45' : 'rotate-0'
                    }`}
                  >
                    +
                  </span>
                </button>
                <Collapse open={isOpen}>
                  <p id={`faq-${i}`} className="pb-5.5 text-[14.5px] leading-relaxed text-white/58 max-w-2xl">{faq.a}</p>
                </Collapse>
              </div>
            );
          })}
          <div className="border-t border-white/10" />
        </div>
      </div>
    </section>
  );
}

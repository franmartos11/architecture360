import Reveal from '@/components/ui/Reveal';

const PUNTOS = [
  {
    title: 'En WhatsApp y en el chat del sitio',
    copy: 'El mismo asistente atiende los dos canales, de día y de noche. Entiende audios y fotos.',
  },
  {
    title: 'Manda el material que pidan',
    copy: 'El brief del proyecto y la ficha en PDF de cada unidad, con los precios del día.',
  },
  {
    title: 'Explica tus planes de pago',
    copy: 'Anticipo, cuotas, refuerzos y saldo a la posesión, con ajuste por CAC o UVA, tal como los cargaste.',
  },
  {
    title: 'Agenda visitas y hace el seguimiento',
    copy: 'Si alguien deja de contestar, le vuelve a escribir. Las visitas quedan en el calendario del equipo.',
  },
  {
    title: 'Lo que no sabe, te lo pregunta',
    copy: 'Las preguntas que no pudo responder quedan en el panel para que completes la información.',
  },
];

// Plan de ejemplo: 98.000 → 30 % anticipo, 50 % en 36 cuotas, 20 % a la posesión.
const PLAN = [
  { label: 'Anticipo (30 %)', value: 'USD 29.400' },
  { label: '36 cuotas, ajuste CAC', value: 'USD 1.361 c/u' },
  { label: 'Saldo a la posesión (20 %)', value: 'USD 19.600' },
];

export default function LandingAssistant() {
  return (
    <section id="asistente" className="border-t border-white/10 bg-white/[0.02] py-16 md:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto grid lg:grid-cols-[1.1fr_.9fr] gap-12 lg:gap-16 items-start">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <h2 className="font-display text-3xl md:text-[44px] font-extrabold tracking-tight text-white leading-[1.06] text-balance">
              Un asistente con IA que contesta con los datos de tu proyecto.
            </h2>
            <p className="text-white/60 text-base md:text-[17px] leading-relaxed max-w-xl">
              Conoce las unidades, los precios, las amenidades y los planes de pago que cargaste. Responde en
              segundos, también a las once de la noche o un domingo.
            </p>
          </div>

          <ul className="flex flex-col">
            {PUNTOS.map((p) => (
              <li key={p.title} className="grid sm:grid-cols-[minmax(0,15rem)_1fr] gap-x-8 gap-y-1 py-4 border-t border-white/10 last:border-b">
                <span className="font-display text-[16.5px] font-bold text-white">{p.title}</span>
                <span className="text-[14.5px] leading-relaxed text-white/55">{p.copy}</span>
              </li>
            ))}
          </ul>
        </div>

        <Reveal className="lg:sticky lg:top-28 flex flex-col gap-4">
          <div className="rounded-[20px] border border-white/10 bg-stone-950 p-6 md:p-7 flex flex-col gap-5">
            <div className="flex items-baseline justify-between gap-4">
              <span className="font-display text-xl font-bold text-white">Unidad 4B</span>
              <span className="text-white/60 text-sm">52 m², balcón norte</span>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-y border-white/10 py-4">
              <span className="text-white/60 text-sm">Precio de lista</span>
              <span className="font-display text-[28px] font-extrabold text-white tracking-tight">USD 98.000</span>
            </div>
            <dl className="flex flex-col gap-3">
              {PLAN.map((row) => (
                <div key={row.label} className="flex items-baseline justify-between gap-4">
                  <dt className="text-[14px] text-white/60">{row.label}</dt>
                  <dd className="text-[15px] font-medium text-white tabular-nums">{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="text-[13.5px] text-white/45 leading-relaxed px-1">
            El plan que ve el comprador en el sitio es el mismo que explica el asistente y el que sale en la ficha
            PDF de la unidad.
          </p>
        </Reveal>
      </div>
    </section>
  );
}

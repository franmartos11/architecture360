import Reveal from '@/components/ui/Reveal';

const STEPS = [
  {
    title: 'Empezá tu prueba gratis',
    copy: 'Creás tu cuenta y verificás tu WhatsApp. Tenés 30 días para probar Atrium con un proyecto, sin tarjeta, y podés invitar a tu equipo.',
  },
  {
    title: 'Cargá el proyecto',
    copy: 'La carga guiada te lleva por los datos, las plantas, las unidades y los precios. Después sumás las panorámicas 360° y los planes de pago.',
  },
  {
    title: 'Conectá el asistente y compartí el link',
    copy: 'Prendés el chat del sitio y mandás el link a compradores e inmobiliarias. Cuando seas cliente, conectás el WhatsApp del proyecto escaneando un QR, como en WhatsApp Web.',
  },
];

export default function LandingHowItWorks() {
  return (
    <section id="como-funciona" className="border-t border-[#DFE3DE] bg-[#ECEFEA] py-16 md:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto grid lg:grid-cols-[.85fr_1.15fr] gap-12">
        <div className="flex flex-col gap-4">
          <h2 className="font-display text-3xl md:text-[44px] font-extrabold tracking-tight text-[#1B1E1C] leading-[1.06]">
            Cómo se empieza.
          </h2>
          <p className="text-[16px] leading-relaxed text-[#5C625E] max-w-md">
            Todo se hace desde el panel. No hace falta tocar código, contratar hosting ni instalar nada.
          </p>
        </div>

        <div className="flex flex-col">
          {STEPS.map((step, i) => (
            <Reveal
              key={step.title}
              delay={i * 0.06}
              className="grid grid-cols-[44px_1fr] gap-5 py-6 border-t border-[#DFE3DE] last:border-b"
            >
              <span className="font-display text-2xl font-extrabold text-brand-500 leading-none pt-0.5">{i + 1}</span>
              <div className="flex flex-col gap-1.5">
                <h3 className="font-display text-xl font-bold text-[#1B1E1C]">{step.title}</h3>
                <p className="text-[15px] leading-relaxed text-[#5C625E] max-w-xl">{step.copy}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

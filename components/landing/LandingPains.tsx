import Reveal from '@/components/ui/Reveal';

// Lo que le cuesta a una desarrolladora vender, en sus palabras, y qué
// cambia con Atrium. Cada respuesta es algo que el producto hace hoy.
const DOLORES = [
  {
    dolor: 'El comprador no puede ir a verlo.',
    detalle: 'Vive en otra ciudad, la obra no se puede visitar o todavía no se construyó. Con fotos y un PDF no alcanza para decidir.',
    respuesta:
      'Lo recorre en 360°, ambiente por ambiente, ve la vista real desde su piso y elige la unidad sobre el plano.',
  },
  {
    dolor: 'Las consultas se enfrían, o se van en preguntas repetidas.',
    detalle: 'Llegan a la noche o el domingo y se contestan el lunes. Y la mayoría es “¿precio?”, “¿cochera?”, “¿cuotas?”.',
    respuesta:
      'El asistente con IA contesta al instante, recomienda unidades, calcula las cuotas y te pasa solo a los que quieren avanzar.',
  },
  {
    dolor: 'Circulan precios que ya no son los de hoy.',
    detalle: 'Listas y fichas viejas que se reenvían por WhatsApp durante meses.',
    respuesta:
      'Precio y disponibilidad se actualizan en el sitio apenas los cambiás, y la ficha PDF de cada unidad sale con los datos del día.',
  },
  {
    dolor: 'No sabés qué inmobiliaria te trae cada cliente.',
    detalle: 'Las consultas llegan mezcladas y la atribución se discute al final.',
    respuesta: 'Cada inmobiliaria comparte su propio link, y cada visita y cada consulta quedan marcadas con su origen.',
  },
];

export default function LandingPains() {
  return (
    <section id="problema" className="border-t border-[#DFE3DE] py-16 md:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col gap-12">
        <div className="grid lg:grid-cols-[1.1fr_.9fr] gap-6 lg:gap-16 items-end">
          <h2 className="font-display text-3xl md:text-[44px] font-extrabold tracking-tight text-[#1B1E1C] leading-[1.06] text-balance">
            Lo que hoy traba una venta, y cómo se destraba.
          </h2>
          <p className="text-[#5C625E] text-base md:text-[17px] leading-relaxed">
            Vender un desarrollo no se pierde en el cierre, se pierde antes: cuando el comprador no entiende lo que
            está comprando o nadie le contesta a tiempo.
          </p>
        </div>

        <div className="flex flex-col">
          {DOLORES.map((d, i) => (
            <Reveal
              key={d.dolor}
              delay={i * 0.04}
              className="grid md:grid-cols-2 gap-x-14 gap-y-3 py-7 border-t border-[#DFE3DE] last:border-b"
            >
              <div className="flex flex-col gap-2">
                <h3 className="font-display text-xl md:text-[24px] font-bold text-[#1B1E1C] leading-snug tracking-tight">
                  {d.dolor}
                </h3>
                <p className="text-[14.5px] leading-relaxed text-[#878D89] max-w-md">{d.detalle}</p>
              </div>
              <p className="text-[15.5px] md:text-[16.5px] leading-relaxed text-[#2F3431] md:pt-1 max-w-lg">
                {d.respuesta}
              </p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

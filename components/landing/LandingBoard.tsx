import Reveal from '@/components/ui/Reveal';

// Filas de ejemplo del tablero de consultas. Las etapas son las del panel
// (lib/lead-events.ts) para que quien entra después reconozca la pantalla.
const FILAS = [
  { nombre: 'Diego Ferrari', origen: 'Link de Inmobiliaria Norte', estado: 'Nuevo', paso: 'Llamar hoy', tono: 'alerta' },
  { nombre: 'Martina Ríos', origen: 'WhatsApp', estado: 'Contactado', paso: 'Visita el sábado 11:00 con Lucía', tono: 'ok' },
  { nombre: 'Ana Pérez', origen: 'Chat del sitio', estado: 'Negociación', paso: 'Mandar plan de pagos', tono: 'ok' },
  { nombre: 'Julián Sosa', origen: 'Formulario del sitio', estado: 'Contactado', paso: 'Volver a escribir el lunes', tono: 'neutro' },
] as const;

const TONOS = {
  ok: 'bg-brand-300/15 text-brand-200',
  alerta: 'bg-[#968676]/25 text-[#e2d3c3]',
  neutro: 'bg-white/[0.07] text-white/70',
} as const;

const PUNTOS = [
  {
    title: 'Consultas y visitas de todos tus proyectos',
    copy: 'Cada una con responsable y próximo paso. Lo que nadie contactó todavía queda arriba.',
  },
  {
    title: 'Un link por inmobiliaria',
    copy: 'Sabés qué broker trajo cada visita al sitio y cada consulta, sin planillas aparte.',
  },
  {
    title: 'Métricas del sitio',
    copy: 'Cuánta gente entra, de dónde llega y qué mira, proyecto por proyecto.',
  },
  {
    title: 'Tu equipo, con su rol',
    copy: 'Administradores, gestores comerciales y editores de contenido, para todos los proyectos de la empresa.',
  },
];

export default function LandingBoard() {
  return (
    <section id="tablero" className="border-t border-white/10 py-16 md:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col gap-12">
        <div className="grid lg:grid-cols-[1.1fr_.9fr] gap-6 lg:gap-16 items-end">
          <h2 className="font-display text-3xl md:text-[44px] font-extrabold tracking-tight text-white leading-[1.06] text-balance">
            Todo el equipo mirando las mismas consultas.
          </h2>
          <p className="text-white/60 text-base md:text-[17px] leading-relaxed">
            Lo que entra por WhatsApp, por el chat, por el formulario o por el link de una inmobiliaria llega al
            mismo tablero, con la conversación completa.
          </p>
        </div>

        <Reveal className="rounded-[20px] border border-white/10 bg-[#151816] overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-white/10">
            <span className="font-display font-bold text-white">Consultas</span>
            <span className="text-sm text-white/55">1 sin contactar</span>
          </div>
          {/* En el celular, una fila por persona; la tabla desde sm. */}
          <ul className="sm:hidden flex flex-col">
            {FILAS.map((f) => (
              <li key={f.nombre} className="flex flex-col gap-1.5 px-5 py-4 border-t border-white/[0.07] first:border-t-0">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-white font-medium text-[15px]">{f.nombre}</span>
                  <span className={`rounded-full px-2.5 py-1 text-[12px] whitespace-nowrap ${TONOS[f.tono]}`}>{f.estado}</span>
                </div>
                <span className="text-[13.5px] text-white/50">{f.origen}</span>
                <span className="text-[14px] text-white/75">{f.paso}</span>
              </li>
            ))}
          </ul>
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[14px]">
              <caption className="sr-only">Ejemplo del tablero de consultas</caption>
              <thead>
                <tr className="text-white/45 text-[13px]">
                  <th scope="col" className="font-normal px-5 py-3">Persona</th>
                  <th scope="col" className="font-normal px-5 py-3">Llegó por</th>
                  <th scope="col" className="font-normal px-5 py-3">Estado</th>
                  <th scope="col" className="font-normal px-5 py-3">Próximo paso</th>
                </tr>
              </thead>
              <tbody>
                {FILAS.map((f) => (
                  <tr key={f.nombre} className="border-t border-white/[0.07]">
                    <td className="px-5 py-3.5 text-white font-medium whitespace-nowrap">{f.nombre}</td>
                    <td className="px-5 py-3.5 text-white/65">{f.origen}</td>
                    <td className="px-5 py-3.5">
                      <span className={`inline-block rounded-full px-2.5 py-1 text-[12.5px] whitespace-nowrap ${TONOS[f.tono]}`}>
                        {f.estado}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-white/65">{f.paso}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>

        <dl className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-6">
          {PUNTOS.map((p) => (
            <div key={p.title} className="flex flex-col gap-1.5 border-t border-white/10 pt-4">
              <dt className="font-display text-[16.5px] font-bold text-white">{p.title}</dt>
              <dd className="text-[14.5px] leading-relaxed text-white/55">{p.copy}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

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
  ok: 'bg-brand-100 text-brand-700',
  alerta: 'bg-[#F0E9E2] text-[#6E5B4B]',
  neutro: 'bg-[#ECEFEA] text-[#5C625E]',
} as const;


export default function LandingBoard() {
  return (
    <section id="tablero" className="border-t border-[#DFE3DE] py-16 md:py-24 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col gap-10">
        <div className="grid lg:grid-cols-[1.1fr_.9fr] gap-6 lg:gap-16 items-end">
          <h2 className="font-display text-3xl md:text-[44px] font-extrabold tracking-tight text-[#1B1E1C] leading-[1.06] text-balance">
            Todo el equipo mirando las mismas consultas.
          </h2>
          <p className="text-[#5C625E] text-base md:text-[17px] leading-relaxed">
            Lo que entra por WhatsApp, por el chat, por el formulario o por el link de una inmobiliaria llega al
            mismo tablero, con la conversación completa.
          </p>
        </div>

        <Reveal className="rounded-[20px] border border-[#DFE3DE] bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#DFE3DE]">
            <span className="font-display font-bold text-[#1B1E1C]">Consultas</span>
            <span className="text-sm text-[#5C625E]">1 sin contactar</span>
          </div>
          {/* En el celular, una fila por persona; la tabla desde sm. */}
          <ul className="sm:hidden flex flex-col">
            {FILAS.map((f) => (
              <li key={f.nombre} className="flex flex-col gap-1.5 px-5 py-4 border-t border-[#DFE3DE] first:border-t-0">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#1B1E1C] font-medium text-[15px]">{f.nombre}</span>
                  <span className={`rounded-full px-2.5 py-1 text-[12px] whitespace-nowrap ${TONOS[f.tono]}`}>{f.estado}</span>
                </div>
                <span className="text-[13.5px] text-[#878D89]">{f.origen}</span>
                <span className="text-[14px] text-[#5C625E]">{f.paso}</span>
              </li>
            ))}
          </ul>
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[14px]">
              <caption className="sr-only">Ejemplo del tablero de consultas</caption>
              <thead>
                <tr className="text-[#878D89] text-[13px]">
                  <th scope="col" className="font-normal px-5 py-3">Persona</th>
                  <th scope="col" className="font-normal px-5 py-3">Llegó por</th>
                  <th scope="col" className="font-normal px-5 py-3">Estado</th>
                  <th scope="col" className="font-normal px-5 py-3">Próximo paso</th>
                </tr>
              </thead>
              <tbody>
                {FILAS.map((f) => (
                  <tr key={f.nombre} className="border-t border-[#DFE3DE]">
                    <td className="px-5 py-3.5 text-[#1B1E1C] font-medium whitespace-nowrap">{f.nombre}</td>
                    <td className="px-5 py-3.5 text-[#5C625E]">{f.origen}</td>
                    <td className="px-5 py-3.5">
                      <span className={`inline-block rounded-full px-2.5 py-1 text-[12.5px] whitespace-nowrap ${TONOS[f.tono]}`}>
                        {f.estado}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-[#5C625E]">{f.paso}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>

        <p className="text-[15px] leading-relaxed text-[#5C625E] max-w-3xl">
          Además: métricas del sitio proyecto por proyecto (cuánta gente entra, de dónde llega y qué mira) y roles
          para tu equipo (administradores, gestores comerciales y editores) en todos los proyectos de la empresa.
        </p>
      </div>
    </section>
  );
}

import Link from 'next/link';

// Pantalla de error con la marca de Atrium (404 y error inesperado del
// sitio de Atrium: landing, login, red social). Va a pantalla completa y
// por encima de todo, como app/proyecto/not-found.tsx, para no heredar el
// chrome de ningún layout. Sin hooks: la usan el not-found (servidor) y el
// error.tsx (cliente).
//
// El sitio de cada proyecto NO usa esta: tiene la suya con el tema del
// proyecto (app/proyecto/[slug]/error.tsx), porque el comprador no sabe qué
// es Atrium.
export default function AtriumErrorScreen({
  code,
  eyebrow,
  title,
  text,
  detail,
  children,
}: {
  /** El número grande de fondo: "404", "500". */
  code: string;
  eyebrow: string;
  title: string;
  text: React.ReactNode;
  /** Línea chica para soporte (el digest del error). */
  detail?: React.ReactNode;
  /** Los botones. */
  children: React.ReactNode;
}) {
  return (
    <main className="fixed inset-0 z-[9999] overflow-y-auto bg-[#F5F6F3] text-[#1B1E1C]">
      {/* Grilla de plano, apenas visible, que se desvanece hacia los bordes. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            'linear-gradient(#DFE3DE 1px, transparent 1px), linear-gradient(90deg, #DFE3DE 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse 60% 55% at 50% 45%, black, transparent)',
          WebkitMaskImage: 'radial-gradient(ellipse 60% 55% at 50% 45%, black, transparent)',
        }}
      />

      <div className="relative min-h-full flex flex-col">
        <header className="px-5 sm:px-8 h-16 flex items-center">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-brand-400 flex items-center justify-center text-brand-900 font-bold text-sm">A</span>
            <span className="font-display font-bold tracking-tight">Atrium</span>
          </Link>
        </header>

        <div className="flex-1 flex items-center justify-center px-5 pb-16">
          <div className="w-full max-w-lg text-center">
            <p
              aria-hidden
              className="font-display font-black leading-none tracking-[-0.06em] text-[clamp(96px,22vw,168px)] text-transparent select-none"
              style={{ WebkitTextStroke: '1.5px #A8B7AF' }}
            >
              {code}
            </p>

            <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-600">{eyebrow}</p>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">{title}</h1>
            <p className="mt-3 text-sm sm:text-base text-[#5C625E] leading-relaxed text-pretty">{text}</p>

            <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">{children}</div>

            {detail && <p className="mt-8 text-xs text-[#8A918C]">{detail}</p>}
          </div>
        </div>
      </div>
    </main>
  );
}

/** Clases de los botones de esta pantalla, para Link y button por igual. */
export const errorButtonPrimary =
  'h-11 px-5 inline-flex items-center justify-center rounded-lg bg-brand-700 text-white text-sm font-medium hover:bg-brand-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700';
export const errorButtonSecondary =
  'h-11 px-5 inline-flex items-center justify-center rounded-lg bg-white border border-[#C5CCC6] text-[#2F3431] text-sm font-medium hover:bg-[#EEF0EC] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700';

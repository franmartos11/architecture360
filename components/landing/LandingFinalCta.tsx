import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import Reveal from '@/components/ui/Reveal';
import { whatsappVentasHref } from '@/lib/landing';

export default function LandingFinalCta() {
  const ventas = whatsappVentasHref();
  return (
    <section id="registro" className="py-16 md:py-20 px-4 sm:px-6 lg:px-8">
      <Reveal className="max-w-7xl mx-auto rounded-[22px] bg-brand-800 p-8 md:p-12 grid gap-8 md:gap-10 md:grid-cols-[1.2fr_0.8fr] items-center">
        <div className="flex flex-col gap-4">
          <h2 className="font-display text-3xl md:text-[44px] leading-[1.1] md:leading-[1.05] tracking-tight font-extrabold text-white">
            Sumá tu empresa a Atrium.
          </h2>
          <p className="text-base md:text-[17px] leading-relaxed text-white/70 max-w-lg">
            Creás tu cuenta, verificás tu WhatsApp y probás Atrium 30 días gratis, sin tarjeta. El primer proyecto puede estar publicado el mismo día.
          </p>
        </div>
        <div className="flex flex-col gap-3 items-start">
          <Link
            href="/admin/signup"
            className="w-full text-center px-6 py-[15px] rounded-[10px] bg-white text-brand-900 text-[15px] font-medium hover:bg-brand-50 transition-colors"
          >
            Probar 30 días gratis
          </Link>
          <Link
            href="/admin/login"
            className="w-full text-center px-6 py-[15px] rounded-[10px] border border-white/25 text-white text-[15px] font-medium hover:bg-white/10 transition-colors"
          >
            Ya tengo cuenta
          </Link>
          {ventas && (
            <a
              href={ventas}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full text-center px-6 py-[15px] rounded-[10px] border border-white/25 text-white text-[15px] font-medium hover:bg-white/10 transition-colors"
            >
              Hablar con ventas
            </a>
          )}
          <span className="text-[13px] text-white/55">Sin instalar nada ni contratar hosting.</span>
        </div>
      </Reveal>
    </section>
  );
}

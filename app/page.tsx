import { FEATURES } from '@/lib/features';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import LandingNav from '@/components/landing/LandingNav';
import LandingHero from '@/components/landing/LandingHero';
import LandingPains from '@/components/landing/LandingPains';
import LandingShow from '@/components/landing/LandingShow';
import LandingTypes from '@/components/landing/LandingTypes';
import LandingAssistant from '@/components/landing/LandingAssistant';
import LandingBoard from '@/components/landing/LandingBoard';
import LandingHowItWorks from '@/components/landing/LandingHowItWorks';
import LandingFaq from '@/components/landing/LandingFaq';
import LandingFinalCta from '@/components/landing/LandingFinalCta';
import LandingFooter from '@/components/landing/LandingFooter';

// Landing del producto en sí (no la de un proyecto inmobiliario individual,
// esas viven en /proyecto/[slug]). Le habla a desarrolladoras desde su
// dolor, vender a quien no puede ir a ver el proyecto (en pozo, en obra,
// terminado pero lejos): qué traba una venta, cómo el
// comprador recorre el proyecto, cómo se muestra cada tipo de desarrollo
// (demo interactiva), el asistente con IA y el tablero del equipo. Lleva a
// pedir acceso para la empresa o a ingresar.
//
// Si ya hay sesión, no tiene sentido mostrarle la landing a alguien que ya
// es cuenta — lo mandamos al feed, o a sus proyectos con la red social apagada.
export default async function HomePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect(FEATURES.social ? '/feed' : '/admin/proyectos');

  return (
    <div className="min-h-screen bg-[#F5F6F3] text-[#1B1E1C]">
      <LandingNav />
      <LandingHero />
      <LandingPains />
      <LandingShow />
      <LandingTypes />
      <LandingAssistant />
      <LandingBoard />
      <LandingHowItWorks />
      <LandingFaq />
      <LandingFinalCta />
      <LandingFooter />
    </div>
  );
}

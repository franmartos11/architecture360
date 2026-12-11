import { FEATURES } from '@/lib/features';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getPublicProjectBySlug } from '@/data/project-repository';
import { LANDING, landingDemo } from '@/lib/landing';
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
// El proyecto de ejemplo se consulta con la misma lectura cacheada del sitio
// público. Si no está publicado, o la base no responde, la landing sale igual,
// sin los botones de ejemplo: nunca un link a "Proyecto no encontrado".
async function cargarDemo() {
  const slug = LANDING.demoSlug?.trim();
  if (!slug) return null;
  try {
    return landingDemo(slug, await getPublicProjectBySlug(slug));
  } catch {
    return null;
  }
}

export default async function HomePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect(FEATURES.social ? '/feed' : '/admin/proyectos');
  const demo = await cargarDemo();

  return (
    <div className="min-h-screen bg-[#F5F6F3] text-[#1B1E1C]">
      <LandingNav />
      <LandingHero demo={demo?.proyecto ?? null} />
      <LandingPains />
      <LandingShow />
      <LandingTypes demo={demo?.proyecto ?? null} />
      <LandingAssistant probar={demo?.asistente ?? null} />
      <LandingBoard />
      <LandingHowItWorks />
      <LandingFaq />
      <LandingFinalCta />
      <LandingFooter />
    </div>
  );
}

import { createClient } from '@/lib/supabase/server';
import { getRequestUser } from '@/lib/supabase/auth';
import { getWorkingCompany } from '@/lib/company/server';
import { isPlatformAdminEmail } from '@/lib/platform-admin';
import AppShell from '@/components/app/AppShell';
import NumberPasteFix from '@/components/admin/NumberPasteFix';
import SupportBanner from '@/components/app/SupportBanner';

// Todo lo que cuelga de este grupo (Mis proyectos, el portfolio propio, y
// cada pantalla dentro de un proyecto vía (project)/layout.tsx) ya requiere
// sesión — la garantiza proxy.ts antes de llegar acá. Este layout monta la
// misma barra de identidad que usa el lado social (app/(social)/layout.tsx)
// para que moverse entre "gestionar proyectos" y "la red" no se sienta como
// cambiar de producto; cada pantalla de adentro sigue poniendo su propio
// chrome específico (el sidebar de ProjectAdminShell, por ejemplo).
export default async function AuthenticatedAdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getRequestUser();

  let profileHandle: string | null = null;
  let avatarImage: string | null = null;
  if (user) {
    const supabase = await createClient();
    const { data: profile } = await supabase.from('profiles').select('handle, avatar_image').eq('id', user.id).maybeSingle();
    profileHandle = profile?.handle ?? null;
    avatarImage = profile?.avatar_image ?? null;
  }

  // En modo soporte, la empresa de la sesión (ver docs/superpowers/specs/2026-12-10-modo-soporte-design.md).
  const mine = user ? await getWorkingCompany() : null;
  const support = mine?.support ?? null;
  // Solo con la empresa aprobada: una pendiente o bloqueada no se muestra como si ya estuviera adentro.
  const companyName = support ? support.companyName : mine?.company?.status === 'approved' ? mine.company.name : null;
  const isPlatformAdmin = isPlatformAdminEmail(user?.email);
  const canSeeDashboard = companyName !== null && (mine?.company?.role === 'administrador' || mine?.company?.role === 'gestor');

  return (
    <>
      <AppShell
        userEmail={user?.email ?? null}
        profileHandle={profileHandle}
        avatarImage={avatarImage}
        companyName={companyName}
        isPlatformAdmin={isPlatformAdmin}
        canSeeDashboard={canSeeDashboard}
        inSupport={support !== null}
      />
      {support && <SupportBanner companyName={support.companyName} companyStatus={support.companyStatus} expiresAt={support.expiresAt} />}
      <NumberPasteFix />
      <div className="pb-14 sm:pb-0">{children}</div>
    </>
  );
}

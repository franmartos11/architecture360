import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/supabase/auth';
import { getWorkingCompany, getMyCompany } from '@/lib/company/server';
import { isPlatformAdminEmail } from '@/lib/platform-admin';
import { loadPendingQuotaRequest } from '@/lib/company/quota-request';
import { companyCanEdit, companyIsLive } from '@/lib/trial';
import AppShell from '@/components/app/AppShell';
import NumberPasteFix from '@/components/admin/NumberPasteFix';
import SupportBanner from '@/components/app/SupportBanner';
import TrialBanner from '@/components/app/TrialBanner';

// Todo lo que cuelga de este grupo (Mis proyectos, el portfolio propio, y
// cada pantalla dentro de un proyecto vía (project)/layout.tsx) ya requiere
// sesión — la garantiza proxy.ts antes de llegar acá. Este layout monta la
// misma barra de identidad que usa el lado social (app/(social)/layout.tsx)
// para que moverse entre "gestionar proyectos" y "la red" no se sienta como
// cambiar de producto; cada pantalla de adentro sigue poniendo su propio
// chrome específico (el sidebar de ProjectAdminShell, por ejemplo).
export default async function AuthenticatedAdminLayout({ children }: { children: React.ReactNode }) {
  // La sesión ya la validó el proxy con Auth: no se vuelve a pedir (ver lib/supabase/session-mark.ts).
  const user = await getSessionUser();

  // El perfil y la empresa de trabajo no dependen entre sí: van en paralelo.
  const [profile, mine] = await Promise.all([
    user
      ? createClient().then(async (supabase) => (await supabase.from('profiles').select('handle, avatar_image').eq('id', user.id).maybeSingle()).data)
      : Promise.resolve(null),
    user ? getWorkingCompany() : Promise.resolve(null),
  ]);
  const profileHandle: string | null = profile?.handle ?? null;
  const avatarImage: string | null = profile?.avatar_image ?? null;

  // En modo soporte, la empresa de la sesión (ver docs/superpowers/specs/2026-12-10-modo-soporte-design.md).
  const support = mine?.support ?? null;
  // Solo con la empresa aprobada: una pendiente o bloqueada no se muestra como si ya estuviera adentro.
  const companyName = support ? support.companyName : mine?.company && companyCanEdit(mine.company.status) ? mine.company.name : null;
  const isPlatformAdmin = isPlatformAdminEmail(user?.email);
  const canSeeDashboard = companyName !== null && (mine?.company?.role === 'administrador' || mine?.company?.role === 'gestor');

  // El botón "← empresa" de Plataforma vuelve a la propia, también en soporte.
  const ownCompanyName = !isPlatformAdmin ? null : support ? ((await getMyCompany())?.company?.name ?? null) : (mine?.company?.name ?? null);

  // La banda de la prueba: solo para administradores de una empresa en prueba, nunca en modo soporte.
  const trial = !support && mine?.company?.status === 'trial' && mine.company.role === 'administrador' && mine.company.trialEndsAt ? mine.company : null;
  const trialPending = trial
    ? await loadPendingQuotaRequest(trial.id, 'pasar_a_cliente').then(
        (r) => r !== null,
        (e) => { console.error('[layout] pedido de pasar a cliente', e); return false; },
      )
    : false;

  return (
    <>
      <AppShell
        userEmail={user?.email ?? null}
        profileHandle={profileHandle}
        avatarImage={avatarImage}
        companyName={companyName}
        isPlatformAdmin={isPlatformAdmin}
        canSeeDashboard={canSeeDashboard}
        ownCompanyName={ownCompanyName}
      />
      {support && <SupportBanner companyName={support.companyName} companyStatus={support.companyStatus} expiresAt={support.expiresAt} />}
      {trial && (
        <TrialBanner
          trialEndsAt={trial.trialEndsAt!}
          expired={!companyIsLive(trial.status, trial.trialEndsAt, new Date())}
          pending={trialPending}
        />
      )}
      <NumberPasteFix />
      {children}
    </>
  );
}

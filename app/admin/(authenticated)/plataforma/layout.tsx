import SideNav from '@/components/app/SideNav';
import { PLATFORM_NAV } from '@/lib/admin-nav';

// Pantallas de Plataforma (solo administrador de la plataforma: lo garantizan
// proxy.ts y las APIs de /api/admin/plataforma). Tema del panel, menú lateral
// y contenedor.
export default function PlataformaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="atrium-ui min-h-[calc(100dvh-var(--app-bar-h))] bg-[#F5F3EE] flex flex-col md:flex-row">
      <SideNav variant="platform" items={PLATFORM_NAV} title="Plataforma" />
      <main className="flex-1 min-w-0 max-w-[1240px] mx-auto w-full px-4 py-6 sm:px-8 sm:py-8">{children}</main>
    </div>
  );
}

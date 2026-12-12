import { companyCanEdit } from '@/lib/trial';
import SideNav from '@/components/app/SideNav';
import { companyNavItems } from '@/lib/admin-nav';
import { getWorkingCompany, countUncontactedLeads } from '@/lib/company/server';

// Menú lateral de las pantallas de empresa (Tablero, Consultas, Visitas,
// Proyectos, Equipo). El panel de un proyecto (grupo (project)) tiene el suyo
// y nunca pasa por acá. getWorkingCompany está cacheada por request: el layout
// raíz ya la pidió, esta llamada no suma una ida a la base.
// `atrium-ui` da el tema del panel (paleta y tipografía) a todo el grupo.
// Cada página trae su propio <main>, ancho y padding.
export default async function CompanyLayout({ children }: { children: React.ReactNode }) {
  const mine = await getWorkingCompany();
  const support = mine?.support ?? null;
  // Solo con la empresa aprobada (o en soporte): una pendiente o bloqueada no
  // ve el menú y las páginas muestran su propio aviso.
  const company = mine?.company ?? null;
  const active = support !== null || (company ? companyCanEdit(company.status) : false);
  const role = !active ? null : support ? 'administrador' : (company?.role ?? null);
  const items = companyNavItems({ role, inSupport: support !== null });
  const sales = role === 'administrador' || role === 'gestor';
  // Sin await: la promesa baja al cliente y el número aparece cuando llega (nunca rechaza, cuenta 0 ante un error).
  const uncontacted: Promise<number> = sales && company ? countUncontactedLeads(company.id) : Promise.resolve(0);
  const title = support ? support.companyName : company?.name ?? '';

  return (
    <div className="atrium-ui min-h-[calc(100dvh-var(--app-bar-h))] bg-[#F5F3EE] flex flex-col md:flex-row">
      {items.length > 0 && (
        <SideNav variant="company" items={items} uncontacted={uncontacted} title={title} subtitle={support ? 'Soporte' : mine?.user.email ?? null} />
      )}
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

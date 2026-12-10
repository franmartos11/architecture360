import { getWorkingCompany, countUncontactedLeads } from '@/lib/company/server';
import CompanyNav from '@/components/admin/CompanyNav';

// Menú compartido de las pantallas de empresa (Tablero, Consultas, Visitas,
// Proyectos, Equipo). Sin empresa, o sin aprobar y fuera de soporte, las
// páginas ya muestran su propio aviso: acá solo se pasa el contenido.
export default async function CompanyLayout({ children }: { children: React.ReactNode }) {
  const mine = await getWorkingCompany();
  const company = mine?.company;
  if (!company || (company.status !== 'approved' && !mine.support)) return <>{children}</>;

  const sales = company.role === 'administrador' || company.role === 'gestor';
  const uncontacted = sales ? await countUncontactedLeads(company.id) : 0;

  return (
    <>
      <CompanyNav role={company.role} uncontacted={uncontacted} support={mine.support != null} />
      {children}
    </>
  );
}

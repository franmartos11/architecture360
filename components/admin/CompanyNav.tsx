'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { CompanyRole } from '@/lib/company-roles';

const ITEMS = [
  { href: '/admin/tablero', label: 'Tablero', sales: true },
  { href: '/admin/consultas', label: 'Consultas', sales: true },
  { href: '/admin/visitas', label: 'Visitas', sales: true },
  { href: '/admin/proyectos', label: 'Proyectos', sales: false },
  { href: '/admin/empresa', label: 'Equipo', sales: false },
];

const TAB = 'inline-flex items-center gap-2 min-h-[44px] px-4 rounded-[10px] text-sm font-semibold whitespace-nowrap';

// Menú de las pantallas de empresa. Editor: solo Proyectos y Equipo.
export default function CompanyNav({ role, uncontacted, support = false }: { role: CompanyRole; uncontacted: number; support?: boolean }) {
  const pathname = usePathname();
  // En soporte, Equipo apuntaría a la empresa propia del admin, no a la que se está atendiendo.
  const items = ITEMS.filter((i) => (!i.sales || role === 'administrador' || role === 'gestor') && !(support && i.href === '/admin/empresa'));

  return (
    <nav aria-label="Menú de la empresa" className="bg-[#F5F3EE]">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-4 flex gap-2 overflow-x-auto">
        {items.map((i) => {
          const active = pathname === i.href || pathname.startsWith(`${i.href}/`);
          return (
            <Link
              key={i.href}
              href={i.href}
              aria-current={active ? 'page' : undefined}
              className={`${TAB} ${active ? 'bg-brand-700 text-white' : 'bg-white border border-gray-200 text-gray-900'}`}
            >
              {i.label}
              {i.href === '/admin/consultas' && uncontacted > 0 && (
                <span
                  aria-label={`${uncontacted} sin contactar`}
                  className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-xs font-semibold inline-flex items-center justify-center ${active ? 'bg-white text-brand-700' : 'bg-brand-700 text-white'}`}
                >
                  {uncontacted}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

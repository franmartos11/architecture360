import type { CompanyRole } from './company-roles';

// `icon`: atributo `d` de un <path> en una grilla de 24x24 (trazo), como NavIcon del panel de proyecto.
export interface NavItem {
  href: string; label: string; key: string; icon: string;
  /** Va abajo, tras una línea (como Configuración en el menú del proyecto). */
  separated?: boolean;
}

const ICONS: Record<string, string> = {
  tablero: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  consultas: 'M3 12h5l2 3h4l2-3h5M5 5h14l2 7v7H3v-7z',
  visitas: 'M4 5h16v16H4zM4 10h16M9 3v4M15 3v4',
  proyectos: 'M5 3h14v18H5zM9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2',
  equipo: 'M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM21 20v-1a4 4 0 0 0-3-3.9M16 4.2a3.5 3.5 0 0 1 0 6.6',
  resumen: 'M3 3v18h18M7 15l4-4 3 3 6-6',
  empresas: 'M4 21V7l8-4 8 4v14M9 21v-6h6v6M9 10h2M13 10h2',
  personas: 'M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  soporte: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H4zM17 14h3v5h-3zM20 19a4 4 0 0 1-4 3h-3',
  'uso-ia': 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z',
};

const COMPANY_ITEMS: (Omit<NavItem, 'icon'> & { sales: boolean })[] = [
  { href: '/admin/tablero', label: 'Tablero', key: 'tablero', sales: true },
  { href: '/admin/consultas', label: 'Consultas', key: 'consultas', sales: true },
  { href: '/admin/visitas', label: 'Visitas', key: 'visitas', sales: true },
  { href: '/admin/proyectos', label: 'Proyectos', key: 'proyectos', sales: false },
  { href: '/admin/empresa', label: 'Equipo', key: 'equipo', sales: false },
];

// Secciones de la barra de empresa según el rol. Editor: Proyectos y Equipo.
// En soporte nunca Equipo: apuntaría a la empresa propia, no a la atendida.
export function companyNavItems({ role, inSupport }: { role: CompanyRole | null; inSupport: boolean }): NavItem[] {
  if (!role) return [];
  const sales = role === 'administrador' || role === 'gestor';
  return COMPANY_ITEMS
    .filter((i) => (!i.sales || sales) && !(inSupport && i.key === 'equipo'))
    .map(({ href, label, key }) => ({ href, label, key, icon: ICONS[key], ...(key === 'equipo' ? { separated: true } : {}) }));
}

export const PLATFORM_NAV: NavItem[] = [
  { href: '/admin/plataforma', label: 'Resumen', key: 'resumen', icon: ICONS['resumen'] },
  { href: '/admin/plataforma/empresas', label: 'Empresas', key: 'empresas', icon: ICONS['empresas'] },
  { href: '/admin/plataforma/personas', label: 'Personas', key: 'personas', icon: ICONS['personas'] },
  { href: '/admin/plataforma/soporte', label: 'Soporte', key: 'soporte', icon: ICONS['soporte'] },
  { href: '/admin/plataforma/uso-ia', label: 'Uso de IA', key: 'uso-ia', icon: ICONS['uso-ia'] },
];

export function navVariant(pathname: string | null | undefined): 'platform' | 'company' {
  return pathname === '/admin/plataforma' || pathname?.startsWith('/admin/plataforma/') ? 'platform' : 'company';
}

// Ítem activo del menú lateral: su ruta o una subruta. Plataforma: Resumen solo
// en su ruta exacta. (El menú no se monta en el panel de un proyecto, /admin.)
export function isNavItemActive(item: NavItem, pathname: string, variant: 'platform' | 'company'): boolean {
  const path = pathname.split('?')[0];
  const under = path === item.href || path.startsWith(`${item.href}/`);
  if (variant === 'platform' && item.href === '/admin/plataforma') return path === item.href;
  return under;
}

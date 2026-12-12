'use client';

import { Suspense, use, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import UncontactedBadge from '@/components/app/UncontactedBadge';
import { isNavItemActive, type NavItem } from '@/lib/admin-nav';
import { LEADS_CHANGED_EVENT } from '@/lib/leads-events';
import { SlidingIndicator, useSlidingIndicator } from '@/components/admin/SlidingIndicator';

// Menú lateral de las pantallas de empresa y de Plataforma. Mismo aspecto que
// el de ProjectAdminShell (fondo claro, ícono de trazo + label, activo en gris
// cálido con indicador que se desliza). En el celular se pliega bajo un botón ☰.
export default function SideNav({
  variant, items, uncontacted, title, subtitle,
}: {
  variant: 'company' | 'platform';
  items: NavItem[];
  /** Consultas sin contactar: promesa del layout del servidor (burbuja en Consultas). */
  uncontacted?: Promise<number> | number;
  /** Nombre de la empresa, o "Plataforma". */
  title: string;
  /** Debajo del nombre: el email de quien entra, o "Soporte" en modo soporte. */
  subtitle?: string | null;
}) {
  const pathname = usePathname() ?? '';
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Cierra el menú mobile al navegar (se ajusta durante el render, como en ProjectAdminShell).
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    setMobileNavOpen(false);
  }

  // Después de un cambio en una consulta (notifyLeadsChanged) se pide solo el número;
  // hasta el primer aviso vale el que mandó el servidor.
  const [fresh, setFresh] = useState<number | null>(null);
  const listens = variant === 'company' && uncontacted != null;
  useEffect(() => {
    if (!listens) return;
    let latest = 0;
    let alive = true;
    const onChange = () => {
      const seq = ++latest;
      fetch('/api/admin/empresa/sin-contactar')
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => {
          // Solo la respuesta del último aviso: una más vieja no pisa a una más nueva.
          if (alive && seq === latest && body && typeof body.count === 'number') setFresh(body.count);
        })
        .catch(() => {});
    };
    window.addEventListener(LEADS_CHANGED_EVENT, onChange);
    return () => {
      alive = false;
      window.removeEventListener(LEADS_CHANGED_EVENT, onChange);
    };
  }, [listens]);
  const count = fresh ?? uncontacted;

  const activeItem = items.find((i) => isNavItemActive(i, pathname, variant)) ?? null;
  const activeKey = activeItem?.key ?? null;
  const activeLabel = activeItem?.label ?? null;
  const { ref: navRef, box: navBox } = useSlidingIndicator<HTMLElement>(activeKey, mobileNavOpen);

  const main = items.filter((i) => !i.separated);
  const separated = items.filter((i) => i.separated);
  const renderItem = (item: NavItem) => {
    const active = item.key === activeKey;
    return (
      <Link key={item.key} href={item.href} data-indicator={item.key} aria-current={active ? 'page' : undefined} className={itemClass(active)}>
        <NavIcon d={item.icon} />
        <span className="flex-1">{item.label}</span>
        {item.key === 'consultas' && count != null && <UncontactedBadge count={count} />}
      </Link>
    );
  };

  const itemClass = (active: boolean) =>
    `flex items-center gap-2.5 min-h-[40px] px-2.5 rounded-lg text-sm transition-[color,background-color,transform] duration-150 active:scale-[0.98] ${
      active ? `text-gray-900 font-semibold ${navBox ? '' : 'bg-[#EAE7E0]'}` : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
    }`;

  return (
    <aside className="w-full md:w-64 bg-gray-50 border-b md:border-b-0 md:border-r border-gray-200 flex-shrink-0 md:sticky md:top-[var(--app-bar-h)] md:h-[calc(100dvh-var(--app-bar-h))] md:overflow-y-auto flex flex-col">
      <div className="px-5 pt-6 pb-4 flex items-start justify-between gap-3 md:block">
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold tracking-[-0.02em] text-gray-900 truncate" title={title}>{title}</p>
          {subtitle && <p className="text-gray-500 text-xs mt-0.5 truncate">{subtitle}</p>}
          {/* Las pantallas no muestran título: en el celular, con el menú plegado, acá se ve dónde estás. */}
          {activeLabel && <p data-current-section="" className="md:hidden text-sm font-medium text-gray-700 mt-1 truncate">{activeLabel}</p>}
        </div>
        <MenuToggle open={mobileNavOpen} count={count} onToggle={() => setMobileNavOpen((open) => !open)} />
      </div>

      <nav
        ref={navRef}
        data-indicator-root=""
        aria-label={variant === 'platform' ? 'Plataforma' : 'Empresa'}
        className={`${mobileNavOpen ? 'flex' : 'hidden'} md:flex relative isolate flex-1 px-3 pb-5 flex-col gap-1`}
      >
        <SlidingIndicator box={navBox} className="rounded-lg bg-[#EAE7E0]" />
        <p className="px-2.5 pt-2 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">
          {variant === 'platform' ? 'Plataforma' : 'Empresa'}
        </p>
        {main.map(renderItem)}
        {separated.length > 0 && (
          <div className="pt-3 mt-2 border-t border-gray-200/80 flex flex-col gap-1">
            {separated.map(renderItem)}
          </div>
        )}
      </nav>
    </aside>
  );
}

// Botón ☰ del celular. Plegado y con consultas sin contactar, lleva un punto rojo
// y el número en su nombre. Con una promesa (la del layout) se lee con use()
// dentro de Suspense; mientras tanto, el botón sin punto.
function MenuToggle({ open, count, onToggle }: { open: boolean; count?: Promise<number> | number; onToggle: () => void }) {
  if (count == null || typeof count === 'number') return <MenuButton open={open} count={count ?? 0} onToggle={onToggle} />;
  return (
    <Suspense fallback={<MenuButton open={open} count={0} onToggle={onToggle} />}>
      <ResolvedMenuButton open={open} count={count} onToggle={onToggle} />
    </Suspense>
  );
}

function ResolvedMenuButton({ open, count, onToggle }: { open: boolean; count: Promise<number>; onToggle: () => void }) {
  return <MenuButton open={open} count={use(count)} onToggle={onToggle} />;
}

function MenuButton({ open, count, onToggle }: { open: boolean; count: number; onToggle: () => void }) {
  const dot = !open && count > 0;
  return (
    <button
      onClick={onToggle}
      className="md:hidden relative w-11 h-11 -mr-2 -mt-1 flex items-center justify-center text-gray-700 hover:text-gray-900 rounded-lg hover:bg-gray-100 transition-colors shrink-0"
      aria-label={open ? 'Cerrar menú' : dot ? `Abrir menú (${count} sin contactar)` : 'Abrir menú'}
      aria-expanded={open}
    >
      <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        {open ? (
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        ) : (
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        )}
      </svg>
      {dot && <span data-unread-dot="" aria-hidden="true" className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-gray-50" />}
    </button>
  );
}

function NavIcon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={d} />
    </svg>
  );
}

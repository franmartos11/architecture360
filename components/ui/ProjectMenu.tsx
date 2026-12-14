'use client';

import LanguageSwitcher from '@/components/i18n/LanguageSwitcher';
import { useCallback, useId, useState } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import Dialog from '@/components/ui/Dialog';
import dynamic from 'next/dynamic';
// Se carga la primera vez que se abre (ver `contactoMontado`): es un
// formulario completo y no hace falta para el primer dibujo.
const LeadCaptureModal = dynamic(() => import('@/components/ui/LeadCaptureModal'), { ssr: false });
import { useContactModal } from '@/hooks/useContactModal';
import { useProjectBasePath } from '@/lib/project-base-path-context';
import { exploreGroup, projectNavHrefs, projectSectionFor, type ProjectNavInfo } from '@/lib/project-nav';
import { useLocale, useT } from '@/lib/i18n/client';
import { crearT } from '@/lib/i18n/t';
import type { Locale } from '@/lib/i18n/locales';

// Menú único del sitio público de un proyecto (rediseño C/D), para pantallas
// de menos de 1200px — desde ahí la barra lista las secciones. Mismo
// orden que la barra; la sección actual queda marcada. Tablet: pantalla
// completa. Mobile: hoja que sube desde abajo, cerca del pulgar, con
// Contactar fijo al final.

// bar: la barra global. light: barras blancas de la ficha de unidad.
type Variant = 'bar' | 'light';

const TRIGGER_CLASS: Record<Variant, string> = {
  bar: 'h-11 w-11 justify-center sm:h-10 sm:w-auto sm:px-4 rounded-full bg-[var(--nav-fg,var(--theme-text-on-dark))]/10 border border-[var(--nav-fg,var(--theme-text-on-dark))]/15 text-[var(--nav-fg,var(--theme-text-on-dark))] hover:bg-[var(--nav-fg,var(--theme-text-on-dark))]/15',
  light: 'w-9 h-9 justify-center rounded-full bg-gray-100 text-gray-600 md:w-auto md:h-auto md:px-4 md:py-1.5 md:rounded-lg md:bg-white md:shadow md:text-gray-700 md:hover:bg-gray-50',
};

export function ProjectMenuButton({ info, variant = 'bar' }: { info: ProjectNavInfo; variant?: Variant }) {
  const [open, setOpen] = useState(false);
  const contactModal = useContactModal();
  // El modal se monta (y se baja su JS) recién la primera vez que se abre.
  const [contactoMontado, setContactoMontado] = useState(false);
  if (contactModal.isOpen && !contactoMontado) setContactoMontado(true);
  const t = useT();
  const close = useCallback(() => setOpen(false), []);
  const [leadMessage, setLeadMessage] = useState<string | undefined>();
  const contact = useCallback((message?: string) => {
    setOpen(false);
    setLeadMessage(message);
    contactModal.open(undefined, { message });
  }, [contactModal]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('sitio.menu.abrir')}
        aria-expanded={open}
        className={`pointer-events-auto flex items-center gap-2 text-sm font-medium whitespace-nowrap transition-colors ${TRIGGER_CLASS[variant]}`}
      >
        <svg className="w-[18px] h-[18px] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
        <span className="hidden sm:inline">{t('sitio.menu.menu')}</span>
      </button>

      <ProjectMenuOverlay
        open={open}
        info={info}
        onClose={close}
        onContact={contact}
      />

      {info.showLeads && contactoMontado && (
        <LeadCaptureModal
          isOpen={contactModal.isOpen}
          onClose={contactModal.close}
          unit={null}
          projectSlug={info.projectSlug}
          defaultMethod={contactModal.method}
          initialMessage={leadMessage}
        />
      )}
    </>
  );
}

export interface ExploreCard { href: string; label: string; image?: string; detail?: string }

// Destinos de "Explorar 3D" — los comparten el menú y el selector de las
// migas de pan (ExploreSwitcher), así los dos listan lo mismo.
export function exploreCardsFor(info: ProjectNavInfo, basePath: string, locale: Locale = 'es'): ExploreCard[] {
  const t = crearT(locale);
  const hrefs = projectNavHrefs(basePath, info.singleUnit, info.explore.plans?.buildingId, info.unitsList);
  // Solo las vistas con contenido: una tarjeta que lleva a una pantalla
  // vacía ("Todavía no hay vista aérea…") no le sirve a nadie.
  const cards: (ExploreCard | null)[] = [
    info.explore.hasFacade
      ? { href: hrefs.masterplan, label: t('nav.fachada'), image: info.explore.facadeImage, detail: info.explore.facadeDetail }
      : null,
    hrefs.plans && info.explore.plans
      ? { href: hrefs.plans, label: info.explore.plans.label, image: info.explore.plans.image, detail: info.explore.plans.detail }
      : null,
    info.hasTour ? { href: hrefs.tour, label: t('nav.recorrido360'), image: info.explore.tourImage, detail: info.explore.tourDetail } : null,
  ];
  return cards.filter((c): c is ExploreCard => !!c);
}

export function ChatIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
    </svg>
  );
}

function ProjectMenuOverlay({ open, info, onClose, onContact }: {
  open: boolean;
  info: ProjectNavInfo;
  onClose: () => void;
  /** message: texto inicial del formulario (ej. "Agendar visita"). */
  onContact: (message?: string) => void;
}) {
  const pathname = usePathname();
  const basePath = useProjectBasePath();
  const hrefs = projectNavHrefs(basePath, info.singleUnit, info.explore.plans?.buildingId, info.unitsList);
  const unitsLabel = info.singleUnit?.label ?? info.unitsLabel;

  const titleId = useId();
  const t = useT();
  const { locale } = useLocale();
  const group = exploreGroup(locale);

  const isActive = (href: string) => pathname.replace(/\/+$/, '') === href.replace(/\/+$/, '');
  const section = projectSectionFor(pathname, basePath, info, locale);
  const exploreCards = exploreCardsFor(info, basePath, locale);

  // Mismo orden que la barra completa (ver Navbar): Proyecto, Explorar 3D,
  // Unidades, Amenities, Ubicación → Contactar (el brief va como botón abajo).
  // Cada sección solo si tiene contenido (ver lib/project-content.ts).
  const after = [
    // Sin listado, "Unidades" no va: el plano está en Explorar 3D.
    info.hasUnits && (info.unitsList || info.singleUnit) && {
      href: hrefs.units,
      label: unitsLabel,
      detail: !info.singleUnit && info.unitsAvailable != null ? t('sitio.menu.disponibles', { count: info.unitsAvailable }) : undefined,
    },
    info.hasAmenities && { href: hrefs.amenities, label: t('nav.amenities') },
    info.hasLocation && { href: hrefs.location, label: t('nav.ubicacion') },
  ].filter((l): l is { href: string; label: string; detail?: string } => !!l);

  // Dialog: portal con las variables del tema, scroll lock, foco, Escape y
  // fondo. Mobile: hoja desde abajo; tablet: modal centrado de 720 px (antes
  // pantalla completa — el contenido ya tenía un máximo de 768 px).
  return (
    <Dialog
      open={open}
      onClose={onClose}
      variant="sheet"
      size="lg"
      padded={false}
      labelledBy={titleId}
      className="!bg-[var(--theme-bg-alt)] !text-[var(--theme-text-on-dark)]"
    >
      <div style={{ fontFamily: 'var(--theme-font-body)' }}>
        <h2 id={titleId} className="sr-only">{t('sitio.menu.menu')}</h2>
        <div className="max-w-3xl mx-auto px-[18px] pb-[22px] md:px-8 md:pb-8 flex flex-col">
          {/* Cabecera — tablet: marca + Cerrar; mobile: tirador de la hoja. */}
          <div className="md:hidden flex justify-center pt-2.5 pb-2">
            <span aria-hidden="true" className="w-10 h-1 rounded-full bg-[var(--theme-text-on-dark)]/25" />
          </div>
          <div className="hidden md:flex h-16 items-center gap-6">
            <span className="flex-1 min-w-0 flex flex-col">
              <span className="font-[family-name:var(--theme-font-heading)] text-[17px] font-semibold leading-tight tracking-tight truncate">{info.projectName}</span>
              {info.projectLocation && (
                <span className="mt-0.5 text-[9px] tracking-[0.24em] uppercase text-[var(--theme-text-on-dark-muted)]">{info.projectLocation}</span>
              )}
            </span>
            <CloseButton onClick={onClose} label={t('sitio.menu.cerrar')} />
          </div>

          <nav aria-label={t('sitio.menu.principal')} className="flex flex-col md:flex-1 md:pt-2">
            <MenuLink href={hrefs.home} label={t('nav.proyecto')} active={isActive(hrefs.home)} onClose={onClose} first />

            {exploreCards.length > 0 && (
              <div className="flex flex-col md:flex-row md:items-center gap-2.5 md:gap-3.5 py-2.5 md:py-1.5 border-t border-[var(--theme-text-on-dark)]/[.08] md:border-0">
                <ActiveLabel active={section?.group === group} className="md:min-w-[150px]">{group}</ActiveLabel>
                <div className="grid grid-cols-3 gap-2 md:flex md:gap-2">
                  {exploreCards.map(card => {
                    const active = card.label === section?.label && section?.group === group;
                    return (
                      <Link
                        key={card.href}
                        href={card.href}
                        onClick={onClose}
                        aria-current={active ? 'page' : undefined}
                        aria-label={card.detail ? `${card.label} — ${card.detail}` : card.label}
                        className={`flex flex-col gap-1.5 text-xs font-medium md:flex-row md:items-center md:gap-1.5 md:pl-1 md:pr-2 md:py-1 md:rounded-lg md:border ${
                          active ? 'md:border-[var(--theme-accent)] md:font-semibold' : 'md:border-[var(--theme-text-on-dark)]/15'
                        }`}
                      >
                        <span
                          className={`relative block w-full aspect-[16/11] md:w-9 md:h-[26px] md:aspect-auto overflow-hidden rounded-lg md:rounded-[5px] bg-[var(--theme-text-on-dark)]/10 box-border ${
                            active ? 'ring-2 ring-[var(--theme-accent)] md:ring-0' : ''
                          }`}
                        >
                          {/* Por el optimizador: antes se bajaba el original (un
                              360 de 2,6 MB) para una miniatura de ~110 px, y
                              en el celular el menú abría con cuadros grises. */}
                          {card.image && (
                            <Image src={card.image} alt="" fill sizes="(max-width: 768px) 34vw, 40px" className="object-cover" />
                          )}
                        </span>
                        {card.label}
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {after.map(link => (
              <MenuLink
                key={link.href}
                {...link}
                // En la ficha de una unidad, "Unidades" también es la sección activa.
                active={isActive(link.href) || (link.href === hrefs.units && /\/unidad\/[^/]+\/?$/.test(pathname))}
                onClose={onClose}
              />
            ))}
          </nav>

          {info.briefUrl && (
            <a
              href={info.briefUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className="mt-2 md:mt-6 h-[52px] md:h-[46px] flex items-center justify-center gap-2 rounded-xl md:rounded-[10px] border border-[var(--theme-text-on-dark)]/20 text-base md:text-sm font-medium hover:bg-[var(--theme-text-on-dark)]/5 transition-colors"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19h14" />
              </svg>
              {t('sitio.menu.descargarBrief')}
            </a>
          )}

          <LanguageSwitcher className="mt-3 md:mt-4 text-[var(--theme-text-on-dark)]" />

          {info.showLeads && (
            <div className="mt-2 md:mt-6 flex gap-2.5">
              <button
                type="button"
                onClick={() => onContact()}
                className="flex-1 h-[52px] md:h-[46px] flex items-center justify-center gap-2 rounded-xl md:rounded-[10px] bg-[var(--theme-accent)] hover:opacity-85 text-[var(--theme-text-on-accent)] text-base md:text-sm font-semibold transition-opacity"
              >
                <span className="md:hidden">{t('sitio.menu.contactarYVisita')}</span>
                <span className="hidden md:inline">{t('sitio.nav.contactar')}</span>
              </button>
              <button
                type="button"
                onClick={() => onContact(t('sitio.lead.msgAgendarVisita'))}
                className="hidden md:flex flex-1 h-[46px] items-center justify-center rounded-[10px] border border-[var(--theme-text-on-dark)]/20 text-sm font-medium hover:bg-[var(--theme-text-on-dark)]/5 transition-colors"
              >
                {t('sitio.menu.agendarVisita')}
              </button>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}

// Sección actual: punto + acento + seminegrita, en mobile y tablet.
function ActiveLabel({ active, className = '', children }: { active: boolean; className?: string; children: React.ReactNode }) {
  return (
    <span className={`flex items-center gap-2 text-xl md:text-[21px] ${active ? 'font-semibold text-[var(--theme-accent)]' : 'md:font-light'} ${className}`}>
      {active && <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[var(--theme-accent)]" />}
      {children}
    </span>
  );
}

function MenuLink({ href, label, detail, active, onClose, first = false }: {
  href: string;
  label: string;
  detail?: string;
  active: boolean;
  onClose: () => void;
  first?: boolean;
}) {
  return (
    <Link
      href={href}
      onClick={onClose}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center justify-between md:justify-start gap-2.5 py-2.5 md:py-1.5 transition-opacity hover:opacity-75 ${
        first ? '' : 'border-t border-[var(--theme-text-on-dark)]/[.08] md:border-0'
      }`}
    >
      <ActiveLabel active={active}>{label}</ActiveLabel>
      {detail && <span className="text-xs text-[var(--theme-text-on-dark-muted)]">{detail}</span>}
    </Link>
  );
}

function CloseButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--theme-text-on-dark)] text-[var(--theme-bg-alt)] text-sm font-semibold hover:opacity-90 transition-opacity"
    >
      <svg className="w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
      {label}
    </button>
  );
}

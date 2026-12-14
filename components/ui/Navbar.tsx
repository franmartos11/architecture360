'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { TransitionLink as Link, useTransitionRouter } from '@/components/ui/TransitionUtils';
import ExploreSwitcher, { navItemClass } from '@/components/ui/ExploreSwitcher';
import dynamic from 'next/dynamic';
// Se carga la primera vez que se abre (ver `contactoMontado`): es un
// formulario completo y no hace falta para el primer dibujo.
const LeadCaptureModal = dynamic(() => import('@/components/ui/LeadCaptureModal'), { ssr: false });
import { ProjectMenuButton } from '@/components/ui/ProjectMenu';
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher';
import { useContactModal } from '@/hooks/useContactModal';
import { useProjectBasePath } from '@/lib/project-base-path-context';
import { exploreGroup, projectNavHrefs, projectSectionFor, type ProjectNavInfo } from '@/lib/project-nav';
import { useLocale, useT } from '@/lib/i18n/client';

// Barra única del sitio público de un proyecto — la misma en la web, en
// Explorar 3D y en la ficha de unidad (rediseño C/D). Según el ancho:
// - ≥1200px: las secciones a la vista + Contactar, sin botón Menú. Una
//   sección sin contenido (ej. un proyecto sin amenities) no aparece.
// - <1200px: barra mínima — marca, dónde estás, Contactar y Menú (el menú
//   único de ProjectMenu). En mobile Contactar y Menú quedan solo con ícono.
// Mismo orden en la barra, el menú y la hoja: Proyecto, Explorar 3D,
// Unidades, Amenities, Ubicación (+ Brief si hay PDF) → Contactar.
// Pantallas recorridas dentro del sitio en esta pestaña (navegación del
// lado del cliente: document.referrer no cambia en esas). Si la nueva ruta es
// la anterior de la pila, fue un "atrás" y se saca; si no, se apila.
const visited: string[] = [];
function trackVisit(path: string) {
  if (visited[visited.length - 1] === path) return;
  if (visited[visited.length - 2] === path) visited.pop();
  else visited.push(path);
}

export default function Navbar({ info }: { info: ProjectNavInfo }) {
  const pathname = usePathname();
  const basePath = useProjectBasePath();
  const contactModal = useContactModal();
  // El modal se monta (y se baja su JS) recién la primera vez que se abre.
  const [contactoMontado, setContactoMontado] = useState(false);
  if (contactModal.isOpen && !contactoMontado) setContactoMontado(true);
  const t = useT();
  const { locale } = useLocale();
  const hrefs = projectNavHrefs(basePath, info.singleUnit, info.explore.plans?.buildingId, info.unitsList);
  const section = projectSectionFor(pathname, basePath, info, locale);
  const isActive = (href: string) => pathname.replace(/\/+$/, '') === href.replace(/\/+$/, '');
  const unitsLabel = info.singleUnit?.label ?? info.unitsLabel;
  // En la ficha de una unidad, "Unidades" también es la sección activa.
  const onUnit = /\/unidad\/[^/]+\/?$/.test(pathname);
  const unitsActive = isActive(hrefs.units) || onUnit;

  // En la portada arranca transparente (texto con el color del tema, sobre
  // el fondo del hero) y al scrollear toma vidrio esmerilado del color de
  // fondo del tema: antes se oscurecía y el cambio a gris oscuro se notaba
  // mucho sobre las secciones claras. En el resto de las páginas va siempre
  // oscura: hay vistas (360, masterplan) que pasan por debajo de la barra.
  const onHome = isActive(hrefs.home);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!onHome) return;
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [onHome]);
  const clear = onHome && !scrolled;
  // «Dónde estás» de la barra mínima: en la portada sería «Proyecto» al lado
  // del nombre del proyecto, que no dice nada y le quitaba lugar al nombre.
  const barSection = onHome ? null : section;
  // En el celular, la ficha de la unidad ya lleva su nombre en su propio
  // encabezado, justo abajo de la barra: repetirlo arriba no decía nada.
  // Ahí la barra lleva solo el nombre del proyecto, como en la portada.
  const mobileBarSection = onUnit ? null : barSection;
  // Color del contenido de la barra. Solo la barra lo usa (no el menú ni el
  // modal de contacto, que tienen su propio fondo oscuro).
  const navVars = {
    '--nav-fg': onHome ? 'var(--theme-text)' : 'var(--theme-text-on-dark)',
    '--nav-fg-muted': onHome ? 'var(--theme-text-muted)' : 'var(--theme-text-on-dark-muted)',
  } as React.CSSProperties;

  // Volver (barra mínima): en todas las páginas menos la portada y la ficha
  // de unidad (que trae su propia barra con volver). Va a la pantalla
  // anterior del sitio; si se entró por un link directo, a la "de arriba":
  // el recorrido de un edificio vuelve al edificio, el resto a la portada.
  const router = useTransitionRouter();
  const onUnitPage = /\/unidad\/[^/]+\/?$/.test(pathname);
  const showBack = !onHome && !onUnitPage;
  const parentHref = pathname.match(/^(.*\/edificio\/[^/]+)\/recorrido\/?$/)?.[1] ?? hrefs.home;
  useEffect(() => { trackVisit(pathname); }, [pathname]);
  const goBack = () => {
    // Hay a dónde volver si se navegó dentro del sitio, o si se llegó desde
    // otra página del mismo sitio (recarga completa).
    const fromSite = !!document.referrer && new URL(document.referrer).origin === window.location.origin;
    if (visited.length > 1 || (fromSite && window.history.length > 1)) router.back();
    else router.push(parentHref);
  };

  return (
    // site-nav: queda quieta durante la transición entre páginas;
    // data-site-nav: ahí corre la línea de navegación lenta (globals.css).
    <nav
      aria-label={t('sitio.nav.principal')}
      data-site-nav=""
      style={{ viewTransitionName: 'site-nav', ...navVars }}
      className="fixed top-0 left-0 right-0 z-50"
    >
      {/* Fondo en una capa aparte: con el blur en el <nav>, el vidrio del
          desplegable de Explorar 3D no podría desenfocar la página (un
          ancestro con backdrop-filter corta el fondo que ven sus hijos). */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 -z-10 border-b transition-[background-color,border-color,backdrop-filter] duration-500 ${
          clear
            ? 'bg-transparent border-transparent'
            : onHome
              ? 'bg-[var(--theme-bg)]/[.86] max-sm:bg-[var(--theme-bg)]/[.97] backdrop-blur-[24px] backdrop-saturate-[1.6] max-sm:[backdrop-filter:none] border-[var(--theme-border)]'
              : 'bg-[var(--theme-bg-alt)]/[.86] max-sm:bg-[var(--theme-bg-alt)]/[.97] backdrop-blur-[24px] backdrop-saturate-[1.6] max-sm:[backdrop-filter:none] border-white/[.08]'
        }`}
      />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* ≥1200px: grilla de tres columnas iguales a los costados para que
            los links queden centrados en la barra, sin importar el largo del
            nombre del proyecto. Abajo de eso, una fila flex como siempre. */}
        <div className="flex items-center gap-3 sm:gap-5 h-16 min-[1200px]:grid min-[1200px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          {showBack && (
            <button
              type="button"
              onClick={goBack}
              aria-label={t('sitio.nav.volver')}
              className="min-[1200px]:hidden -ml-2 -mr-1.5 sm:-mr-3 w-11 h-11 shrink-0 flex items-center justify-center rounded-lg text-[var(--nav-fg)]"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
            </button>
          )}
          {/* Marca — este sitio es white-label: lleva el nombre del proyecto, no el de la plataforma. */}
          <Link
            href={hrefs.home}
            aria-label={info.projectLocation
              ? t('sitio.nav.inicioConLugar', { nombre: info.projectName, lugar: info.projectLocation })
              : t('sitio.nav.inicio', { nombre: info.projectName })}
            // En la portada no hay «dónde estás» al lado: el nombre puede
            // usar todo el ancho libre (antes salía «Duplex Rincones …»
            // aun en 1920 y, en un iPhone SE, solo «P» del «Proyecto»). En el celu
            // va en hasta dos renglones: un nombre largo no entra en uno.
            // En el resto de las páginas, en el celu va el bloque apilado de
            // abajo (nombre arriba, sección abajo) en vez de esta fila; en la
            // tablet el que se acorta es el nombre, no la sección.
            className={`hit-44 min-w-0 shrink flex flex-col ${mobileBarSection ? 'max-sm:hidden' : ''}`}
          >
            <span className={`block font-[family-name:var(--theme-font-heading)] text-[17px] sm:text-lg font-semibold leading-tight tracking-tight text-[var(--nav-fg)] ${onHome ? 'max-sm:text-[15px] max-sm:line-clamp-2 sm:truncate md:max-[1199px]:max-w-[460px]' : onUnit ? 'max-sm:text-[15px] max-sm:line-clamp-2 sm:truncate sm:max-w-[40vw] min-[1200px]:max-w-full md:max-[1199px]:max-w-[280px]' : 'truncate max-w-[40vw] min-[1200px]:max-w-full md:max-[1199px]:max-w-[280px]'}`}>
              {info.projectName}
            </span>
            {info.projectLocation && (
              <span className="hidden sm:block mt-0.5 text-[11px] tracking-[0.2em] uppercase text-[var(--nav-fg-muted)] truncate max-w-[280px]">
                {info.projectLocation}
              </span>
            )}
          </Link>

          {/* Celular, fuera de la portada: nombre y sección en una fila no
              entraban (el nombre se llevaba todo y quedaba «U…», o «Explorar
              3D» se partía y se metía abajo del botón de contacto). Van
              apilados y cada renglón usa todo el ancho libre. */}
          {mobileBarSection && (
            <div className="sm:hidden flex-1 min-w-0 flex flex-col leading-tight">
              <Link
                href={hrefs.home}
                aria-label={t('sitio.nav.inicio', { nombre: info.projectName })}
                className="hit-44 block self-start max-w-full truncate text-xs text-[var(--nav-fg-muted)]"
              >
                {info.projectName}
              </Link>
              <span className="block truncate text-[15px] font-semibold text-[var(--nav-fg)]">{mobileBarSection.label}</span>
            </div>
          )}

          <span aria-hidden="true" className={`w-px h-7 shrink-0 bg-[var(--nav-fg)]/20 min-[1200px]:hidden max-sm:hidden ${barSection ? '' : 'hidden'}`} />

          {/* Barra completa (≥1200px) */}
          <div className="hidden min-[1200px]:flex items-center gap-1">
            <Link href={hrefs.home} aria-current={onHome ? 'page' : undefined} className={navItemClass(onHome)}>
              {t('nav.proyecto')}
            </Link>
            <ExploreSwitcher info={info} current={section?.group === exploreGroup(locale) ? section.label : undefined} />
            {/* Cada sección solo si tiene contenido (ver lib/project-content.ts). */}
            {/* Sin listado, "Unidades" no va: el plano está en Explorar 3D. */}
            {info.hasUnits && (info.unitsList || info.singleUnit) && (
              <Link href={hrefs.units} aria-current={unitsActive ? 'page' : undefined} className={`flex items-center gap-2 ${navItemClass(unitsActive)}`}>
                {unitsLabel}
                {!info.singleUnit && info.unitsAvailable != null && (
                  <span className="px-[7px] py-0.5 rounded-full text-[11px] font-semibold bg-[var(--theme-accent)]/25 text-[var(--nav-fg)]">
                    {info.unitsAvailable}<span className="sr-only"> {t('sitio.nav.disponibles')}</span>
                  </span>
                )}
              </Link>
            )}
            {info.hasAmenities && (
              <Link href={hrefs.amenities} aria-current={isActive(hrefs.amenities) ? 'page' : undefined} className={navItemClass(isActive(hrefs.amenities))}>
                {t('nav.amenities')}
              </Link>
            )}
            {info.hasLocation && (
              <Link href={hrefs.location} aria-current={isActive(hrefs.location) ? 'page' : undefined} className={navItemClass(isActive(hrefs.location))}>
                {t('nav.ubicacion')}
              </Link>
            )}
            {/* El brief es un PDF: link común (no TransitionLink), en otra pestaña. */}
            {info.briefUrl && (
              <a href={info.briefUrl} target="_blank" rel="noopener noreferrer" className={`flex items-center gap-1.5 ${navItemClass(false)}`}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19h14" />
                </svg>
                {t('sitio.nav.brief')}
              </a>
            )}
          </div>

          {/* Barra mínima (<1200px): dónde estás. En Explorar 3D, mobile
              apila "Explorar 3D" sobre la vista; desde sm van en una línea. */}
          <div className="min-[1200px]:hidden max-sm:hidden shrink-0 max-w-[45%] min-w-0 flex items-center text-[var(--nav-fg)]">
            {barSection?.group ? (
              <>
                <span className="md:hidden min-w-0 flex flex-col">
                  <span className="text-xs text-[var(--nav-fg-muted)] truncate">{barSection.group}</span>
                  <span className="text-[15px] font-semibold truncate">{barSection.label}</span>
                </span>
                <span className="hidden md:flex items-baseline gap-2.5 min-w-0 text-[15px]">
                  <span className="text-[var(--nav-fg-muted)] whitespace-nowrap">{barSection.group}</span>
                  <span aria-hidden="true" className="text-[var(--nav-fg)]/35">/</span>
                  <span className="font-semibold truncate">{barSection.label}</span>
                  {barSection.detail && <span className="text-sm text-[var(--nav-fg-muted)] truncate">{barSection.detail}</span>}
                </span>
              </>
            ) : barSection && (
              <span className="min-w-0 flex items-baseline gap-2 sm:gap-3 text-sm sm:text-[15px]">
                <span className="font-semibold truncate">{barSection.label}</span>
                {barSection.detail && (
                  <span className="hidden sm:inline text-[13px] sm:text-sm text-[var(--nav-fg-muted)] truncate">{barSection.detail}</span>
                )}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto justify-self-end">
            {/* En el celular el idioma va en el menú. */}
            <LanguageSwitcher className="hidden min-[1200px]:inline-flex" />
            {info.showLeads && (
              <button
                type="button"
                onClick={() => contactModal.open()}
                aria-label={t('sitio.nav.contactar')}
                className="nav-cta h-11 w-11 sm:h-10 sm:w-auto sm:px-5 text-[15px] font-semibold whitespace-nowrap"
              >
                {/* En mobile no entra el texto: queda redondo con un sobre. */}
                <svg className="sm:hidden w-[18px] h-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="14" rx="3" />
                  <path d="m4 7 8 6 8-6" />
                </svg>
                <span className="hidden sm:inline">{t('sitio.nav.contactar')}</span>
              </button>
            )}
            <div className="min-[1200px]:hidden">
              <ProjectMenuButton info={info} />
            </div>
          </div>
        </div>
      </div>

      {info.showLeads && contactoMontado && (
        <LeadCaptureModal
          isOpen={contactModal.isOpen}
          onClose={contactModal.close}
          unit={null}
          projectSlug={info.projectSlug}
          defaultMethod={contactModal.method}
        />
      )}
    </nav>
  );
}

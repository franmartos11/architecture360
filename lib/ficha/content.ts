import type { Building, Project, Room, Unit } from '@/types';
import type { ProjectTypeConfig } from '@/lib/project-types';
import {
  formatPrice, getStatusLabel, getStatusColor, unitIsDwelling, unitCategory,
  unitCategoryLabel, cocheraLabel, unitConditionLabel, unitGalleryImages, orientationLabel,
} from '@/lib/units';
import { boostsLabel, computePlan, showUnitCalculator, indexLabel, type FinancingPlan } from '@/lib/financing';
import { progressHeadline } from '@/lib/construction-progress-view';
import { directionCode, pickUnitView } from '@/lib/floor-views';
import { intlLocale, type Locale } from '@/lib/i18n/locales';
import { crearT, type T } from '@/lib/i18n/t';
import { etiquetaCatalogo, etiquetaPiso } from '@/lib/i18n/catalogo';
import { normalizeRef } from '@/lib/analytics/ref';
import { getPreset } from '@/lib/theme-presets';
import { contrastRatio } from '@/lib/color-contrast';
import { slugify } from '@/lib/slug';
import { formatPhoneForDisplay } from '@/lib/phone-format';
import { toWinAnsi } from './winansi';

// Qué muestra la ficha PDF de una unidad. Puro: decide contenido y textos;
// el dibujo vive en FichaDocument y la carga de datos en la ruta. Nunca
// muestra lo que el sitio oculta (precio, estado, planes). Sale en el idioma
// pedido: los textos fijos del diccionario (ficha.*) y las etiquetas de lib/
// en ese idioma; el contenido de la desarrolladora ya llega traducido.
// Spec: docs/superpowers/specs/2026-11-24-ficha-pdf-unidad-design.md

export interface FichaInput {
  project: Project;
  unit: Unit;
  buildingName: string;
  /** Edificio completo (para vista desde el piso y portada); opcional para tests livianos. */
  building?: Building;
  typeConfig: ProjectTypeConfig;
  plans: FinancingPlan[];
  /** URL pública de la unidad (projectCanonical), sin query. */
  unitUrl: string;
  /** Crudo de la query: se normaliza acá. */
  ref: string | null;
  isDraft: boolean;
  now: Date;
  /** Idioma de la ficha (el de la página desde la que se pidió). */
  locale: Locale;
}

export interface FichaPlanRow {
  name: string;
  /** Precio con descuento/recargo; null si el plan no ajusta el precio. */
  planPrice: string | null;
  lines: string[];
  indexNote: string | null;
  note: string | null;
}

export interface FichaRoomRow {
  name: string;
  area: string | null;
  features: string | null;
}

export interface FichaTheme {
  bg: string;
  bgAlt: string;
  bgAccent: string;
  surface: string;
  text: string;
  textMuted: string;
  textOnDark: string;
  textOnDarkMuted: string;
  accent: string;
  textOnAccent: string;
  border: string;
  radius: number;
  radiusSm: number;
}

/** Títulos de sección y avisos fijos del PDF, en el idioma de la ficha. */
export type FichaLabels = Record<
  'datos' | 'comodidades' | 'ambientes' | 'otrasPlantas' | 'galeria' | 'planes' | 'amenities' | 'entorno'
  | 'verMapa' | 'fichaProyecto' | 'consultaPrecio' | 'borrador' | 'legal'
  /** Antecede al precio del plan ("Precio con el plan US$ 90.000"). */
  | 'precioConPlan'
  /** Pie: "Ficha generada el 24/11/2026". */
  | 'generadaEl'
  /** Título del documento (metadatos del PDF). */
  | 'documento',
  string
>;

export interface FichaContent {
  projectName: string;
  location: string;
  unitName: string;
  status: { label: string; color: string } | null;
  subtitle: string | null;
  projectSummary: string | null;
  progress: string | null;
  specs: string[];
  features: string[];
  rooms: FichaRoomRow[];
  amenities: string[];
  nearby: string[];
  mapUrl: string | null;
  academic: { label: string; value: string }[];
  price: { label: string; amount: string } | null;
  askPrice: boolean;
  plans: FichaPlanRow[];
  plansNote: string | null;
  qrUrl: string;
  /** "Escaneá para ver…": solo promete el recorrido y el precio si el sitio los tiene. */
  qrLead: string;
  whatsapp: { label: string; href: string } | null;
  accent: string;
  theme: FichaTheme;
  draft: boolean;
  generatedOn: string;
  labels: FichaLabels;
  imageUrls: {
    hero: string | null;
    plan: string | null;
    gallery: { url: string; caption: string | null }[];
    extraPlans: { url: string; label: string }[];
  };
}

const FALLBACK_ACCENT = '#1c1a17';

const DATE_FMT: Record<Locale, Intl.DateTimeFormat> = {
  es: new Intl.DateTimeFormat(intlLocale('es'), { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' }),
  en: new Intl.DateTimeFormat(intlLocale('en'), { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' }),
};

/** En hora de Argentina: DD/MM/AAAA en castellano, MM/DD/YYYY en inglés. */
export function fichaDate(now: Date, locale: Locale = 'es'): string {
  return DATE_FMT[locale].format(now);
}

export function fichaFileName(projectName: string, unitName: string): string {
  return `ficha-${slugify(projectName)}-${slugify(unitName)}.pdf`;
}

/**
 * Datos de la unidad, con las mismas etiquetas y condiciones que la tarjeta
 * del visor (components/unit/UnitViewer.tsx). Diferencias: dormitorios y
 * baños van siempre en viviendas (la ficha no tiene la lista de ambientes)
 * y se antepone piso/edificio.
 */
export function unitSpecLines(
  unit: Unit,
  o: { unitIsLand: boolean; hasUnitStep: boolean; hasFloorStep: boolean; buildingName: string; locale?: Locale },
): string[] {
  const locale = o.locale ?? 'es';
  const t = crearT(locale);
  const land = o.unitIsLand;
  const dwelling = !land && unitIsDwelling(unit);
  // En castellano la orientación va como está cargada ("NE", "O"); en inglés,
  // el rumbo en palabras (la "O" de Oeste no se entiende en inglés).
  const orientation = locale === 'es' ? unit.orientation : orientationLabel(unit.orientation, locale) || unit.orientation;
  const lines: (string | false | null | undefined)[] = [
    o.hasFloorStep && `${unit.floor === 0 ? t('ficha.spec.plantaBaja') : t('ficha.spec.piso', { n: unit.floor })}${o.buildingName ? ` · ${o.buildingName}` : ''}`,
    t(land ? 'ficha.spec.superficie' : 'ficha.spec.areaTotal', { n: unit.totalArea }),
    !land && t('ficha.spec.areaInterna', { n: unit.innerArea }),
    !land && unit.balconyArea > 0 && t('ficha.spec.areaBalcones', { n: unit.balconyArea }),
    !land && unit.externalArea > 0 && t('ficha.spec.areaExterna', { n: unit.externalArea }),
    !land && !!unit.lotSize && t('ficha.spec.terreno', { n: unit.lotSize }),
    !land && !!unit.ceilingHeight && t('ficha.spec.alturaTecho', { n: unit.ceilingHeight }),
    dwelling && t('ficha.spec.dormitorios', { count: unit.bedrooms }),
    dwelling && t('ficha.spec.banos', { count: unit.bathrooms }),
    dwelling && !o.hasUnitStep && !!unit.livingRooms && t('ficha.spec.livings', { count: unit.livingRooms }),
    dwelling && !o.hasUnitStep && !!unit.kitchens && t('ficha.spec.cocinas', { count: unit.kitchens }),
    dwelling && !o.hasUnitStep && !!unit.otherRoomsCount && t('ficha.spec.otrosAmbientes', {
      count: unit.otherRoomsCount,
      detalle: unit.otherRoomsDescription ? ` (${unit.otherRoomsDescription})` : '',
    }),
    !land && !!unit.floorsCount && unit.floorsCount > 1 && t('ficha.spec.plantas', { n: unit.floorsCount }),
    !land && !!orientation && t('ficha.spec.orientacion', { o: orientation }),
    dwelling && unit.hasServiceRoom && t('ficha.spec.cuartoServicio'),
    !land && !!unit.garageSpaces && cocheraLabel(unit, locale),
    !land && parkingSpotSummary(unit, t, locale),
    !land && !!unit.condition && unitConditionLabel(unit.condition, locale),
    !land && !!unit.hoaFee && t('ficha.spec.expensas', { precio: formatPrice(unit.hoaFee, unit.currency, locale) }),
  ];
  return lines.filter((l): l is string => typeof l === 'string' && l.length > 0);
}

function parkingSpotSummary(unit: Unit, t: T, locale: Locale): string | null {
  const spots = unit.parkingSpots?.filter(s => s.label?.trim() || s.floorLabel?.trim()) ?? [];
  if (spots.length === 0) return null;
  const formatted = spots.map(s => {
    const label = s.label?.trim();
    const floor = s.floorLabel?.trim() && etiquetaPiso(s.floorLabel.trim(), locale);
    if (label && floor) return `${label} (${floor})`;
    return label || floor || '';
  }).filter(Boolean);
  if (formatted.length === 0) return null;
  return t('ficha.spec.cocherasAsignadas', { count: formatted.length, lista: formatted.join(', ') });
}

function planRow(plan: FinancingPlan, price: number, currency: string, t: T, locale: Locale): FichaPlanRow {
  const r = computePlan(price, plan);
  const fmt = (n: number) => formatPrice(Math.round(n), currency, locale);
  const lines = [t(plan.downPaymentPct >= 100 ? 'ficha.plan.contado' : 'ficha.plan.anticipo', { monto: fmt(r.downPayment) })];
  if (plan.installments > 0) lines.push(t('ficha.plan.cuotas', { count: plan.installments, monto: fmt(r.installmentAmount) }));
  if (plan.boosts > 0) {
    lines.push(t('ficha.plan.refuerzos', { refuerzos: boostsLabel(plan.boosts, plan.boostEveryMonths, locale), monto: fmt(r.boostAmount) }));
  }
  if (r.possessionAmount > 0.5) lines.push(t('ficha.plan.saldoPosesion', { monto: fmt(r.possessionAmount) }));
  const adjusts = plan.index !== 'ninguno' && (plan.installments > 0 || plan.boosts > 0);
  return {
    name: plan.name,
    planPrice: plan.priceAdjustmentPct ? fmt(r.planPrice) : null,
    lines,
    indexNote: adjusts ? t('ficha.plan.ajuste', { indice: indexLabel(plan.index, locale) }) : null,
    note: plan.note?.trim() || null,
  };
}

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function mixHex(fg: string, bg: string, alpha: number): string {
  const a = parseHex(fg);
  const b = parseHex(bg);
  if (!a || !b) return fg;
  const ch = (i: number) => Math.round(a[i] * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0');
  return `#${ch(0)}${ch(1)}${ch(2)}`;
}

function parseRadiusPt(raw: string | undefined): number {
  if (!raw) return 4;
  const s = raw.trim().toLowerCase();
  if (s === '0' || s === '0px' || s === '0rem') return 0;
  if (s.endsWith('rem')) {
    const n = parseFloat(s);
    return Number.isFinite(n) ? Math.min(12, Math.max(0, Math.round(n * 8))) : 4;
  }
  if (s.endsWith('px')) {
    const n = parseFloat(s);
    return Number.isFinite(n) ? Math.min(12, Math.max(0, Math.round(n * 0.5))) : 4;
  }
  return 4;
}

function themeOf(project: Project): FichaTheme {
  const preset = getPreset(project.themeConfig?.presetKey);
  const t = { ...preset.tokens, ...project.themeConfig?.customColors };
  let accent = t.accent;
  try {
    if (!accent || contrastRatio(accent, t.surface) < 3) {
      accent = contrastRatio(FALLBACK_ACCENT, t.surface) >= 3 ? FALLBACK_ACCENT : t.text;
    }
  } catch {
    accent = contrastRatio(FALLBACK_ACCENT, t.surface) >= 3 ? FALLBACK_ACCENT : t.text;
  }
  let textOnAccent = t.textOnDark;
  try {
    textOnAccent = contrastRatio(t.textOnDark, accent) >= contrastRatio(t.text, accent) ? t.textOnDark : t.text;
  } catch { /* fallback to textOnDark */ }
  const radius = parseRadiusPt(project.themeConfig?.radius ?? t.radius);
  return {
    bg: t.bg,
    bgAlt: t.bgAlt,
    bgAccent: t.bgAccent,
    surface: t.surface,
    text: t.text,
    textMuted: mixHex(t.text, t.surface, 0.65),
    textOnDark: t.textOnDark,
    textOnDarkMuted: mixHex(t.textOnDark, t.bgAlt, 0.72),
    accent,
    textOnAccent,
    border: mixHex(t.text, t.surface, 0.14),
    radius,
    radiusSm: radius === 0 ? 0 : Math.max(2, Math.round(radius * 0.5)),
  };
}

// Lo que no es texto impreso: links, colores, URLs de imágenes. No se limpia
// (cambiarle un carácter a una URL la rompe).
const NOT_PRINTED = new Set<string>(['qrUrl', 'href', 'mapUrl', 'url', 'hero', 'plan', 'accent', 'color', 'theme']);

/** Todo el texto de la ficha pasado a WinAnsi (ver ./winansi), sin tocar lo de NOT_PRINTED. */
function printable<T>(value: T, key?: string): T {
  if (key && NOT_PRINTED.has(key)) return value;
  if (typeof value === 'string') return toWinAnsi(value) as T;
  if (Array.isArray(value)) return value.map(v => printable(v)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, printable(v, k)])) as T;
  }
  return value;
}

function excerpt(raw: string | undefined, max = 220): string | null {
  const clean = raw?.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max).replace(/\s+\S*$/, '');
  return `${cut || clean.slice(0, max)}…`;
}

function collectRooms(unit: Unit, locale: Locale): FichaRoomRow[] {
  const toRow = (r: Room, prefix?: string): FichaRoomRow => ({
    name: prefix ? `${prefix} · ${r.name}` : r.name,
    area: typeof r.area === 'number' && r.area > 0 ? `${r.area} m²` : null,
    features: r.features?.length ? r.features.map(f => etiquetaCatalogo(f, locale)).join(', ') : null,
  });
  const base = (unit.rooms ?? []).filter(r => r.name?.trim()).map(r => toRow(r));
  const extra = (unit.levels ?? []).flatMap(l =>
    (l.rooms ?? []).filter(r => r.name?.trim()).map(r => toRow(r, l.label?.trim() && etiquetaPiso(l.label.trim(), locale)))
  );
  return [...base, ...extra];
}

function collectAcademic(project: Project, t: T): { label: string; value: string }[] {
  if (project.saleMode !== 'showcase') return [];
  const rows: { label: string; value: string }[] = [];
  if (project.academicInstitution?.trim()) rows.push({ label: t('ficha.academico.institucion'), value: project.academicInstitution.trim() });
  if (project.academicCareer?.trim()) rows.push({ label: t('ficha.academico.carrera'), value: project.academicCareer.trim() });
  if (project.academicYear?.trim()) rows.push({ label: t('ficha.academico.anio'), value: project.academicYear.trim() });
  if (project.academicTutor?.trim()) rows.push({ label: t('ficha.academico.tutor'), value: project.academicTutor.trim() });
  if (project.academicTeam?.trim()) rows.push({ label: t('ficha.academico.equipo'), value: project.academicTeam.trim() });
  if (project.collaborators?.length) {
    const credits = project.collaborators
      .map(c => c.contribution?.trim() ? `${c.displayName} (${c.contribution.trim()})` : c.displayName)
      .join(', ');
    if (credits) rows.push({ label: t('ficha.academico.creditos'), value: credits });
  }
  return rows;
}

function collectGallery(
  unit: Unit,
  building: Building | undefined,
  hero: string | null,
  plan: string | null,
  t: T,
  locale: Locale,
): { url: string; caption: string | null }[] {
  const seen = new Set<string>([hero, plan].filter((u): u is string => !!u));
  const out: { url: string; caption: string | null }[] = [];
  const push = (url: string | null | undefined, caption: string | null) => {
    if (!url || seen.has(url) || out.length >= 3) return;
    seen.add(url);
    out.push({ url, caption });
  };

  // Vista desde el piso hacia la orientación de la unidad (dato real del relevamiento).
  if (building?.floors?.length) {
    const view = pickUnitView(building.floors, unit);
    const photo = view?.photos[view.initialIndex];
    if (photo) {
      push(photo.url, t('ficha.vistaDesde', { piso: etiquetaPiso(view.floorLabel, locale), dir: directionCode(photo.direction, locale) }));
    }
  }
  for (const img of unitGalleryImages(unit)) {
    push(img, null);
  }
  push(unit.floorPlan3dUrl, t('ficha.planta3d'));
  push(building?.coverImage, building?.name || null);
  return out;
}

function collectExtraPlans(unit: Unit, mainPlan: string | null, t: T, locale: Locale): { url: string; label: string }[] {
  const seen = new Set<string>(mainPlan ? [mainPlan] : []);
  const out: { url: string; label: string }[] = [];
  for (const level of unit.levels ?? []) {
    const url = level.planImage || level.plan3dImage;
    if (!url || seen.has(url) || out.length >= 2) continue;
    seen.add(url);
    const label = level.label?.trim();
    out.push({ url, label: label ? etiquetaPiso(label, locale) : t('ficha.plantaAdicional') });
  }
  return out;
}

export function buildFichaContent(input: FichaInput): FichaContent {
  return printable(fichaContentRaw(input));
}

function fichaContentRaw(input: FichaInput): FichaContent {
  const { project, unit, building, typeConfig, plans, now, locale } = input;
  const t = crearT(locale);
  const today = fichaDate(now, locale);
  const currency = unit.currency || 'USD';
  const unitIsLand = typeConfig.unitIsLand;
  const buildingName = building?.name || input.buildingName;

  const showsPrice = typeConfig.showPrice && !!unit.price && unit.price > 0;
  const showsPlans = showsPrice && plans.length > 0 && showUnitCalculator({
    showCalculator: typeConfig.showCalculator, price: unit.price, unitIsLand, plansCount: plans.length,
  });
  const planRows = showsPlans ? plans.map(p => planRow(p, unit.price!, currency, t, locale)) : [];

  const hasTour = !!(unit.tourImageUrl || unit.tourData);
  const offersPrice = showsPrice || typeConfig.showLeads;
  const qrLead = hasTour
    ? t(offersPrice ? 'ficha.qr.3dRecorridoPrecio' : 'ficha.qr.3dRecorrido')
    : t(offersPrice ? 'ficha.qr.onlinePrecio' : 'ficha.qr.online');

  const ref = normalizeRef(input.ref);
  const digits = project.whatsappNumber?.replace(/\D/g, '') ?? '';

  const hero = unit.interiorImageUrl || unit.galleryImages?.[0] || unit.floorPlan3dUrl || null;
  const plan = unit.technicalPlanUrl || unit.plan3dUrl || unit.roomPlanImage || null;

  const projectSummary = project.tagline?.trim()
    || (project.saleMode === 'showcase' ? excerpt(project.description) : null);

  const amenities = (project.amenities ?? [])
    .filter(a => !a.buildingId || a.buildingId === unit.buildingId)
    .map(a => a.name?.trim())
    .filter((n): n is string => !!n);

  const nearby = (project.pointsOfInterest ?? []).slice(0, 6).map(poi => {
    const dist = poi.walkMinutes ? t('ficha.aPie', { n: poi.walkMinutes }) : poi.distanceLabel?.trim();
    return dist ? `${poi.name} (${dist})` : poi.name;
  });

  const mapUrl = typeof project.latitude === 'number' && typeof project.longitude === 'number'
    ? `https://maps.google.com/?q=${project.latitude},${project.longitude}`
    : null;

  return {
    projectName: project.name,
    location: project.location,
    unitName: unit.name,
    status: typeConfig.showStatus ? { label: getStatusLabel(unit.status, locale), color: getStatusColor(unit.status) } : null,
    subtitle: unitIsLand ? null : unitIsDwelling(unit) ? unit.modelName || null : unitCategoryLabel(unitCategory(unit), locale),
    projectSummary,
    progress: project.constructionProgress ? progressHeadline(project.constructionProgress, locale) : null,
    specs: unitSpecLines(unit, { unitIsLand, hasUnitStep: typeConfig.hasUnitStep, hasFloorStep: typeConfig.hasFloorStep, buildingName, locale }),
    features: (unit.features ?? []).map(f => f.trim()).filter(Boolean).map(f => etiquetaCatalogo(f, locale)),
    rooms: unitIsLand ? [] : collectRooms(unit, locale),
    amenities,
    nearby,
    mapUrl,
    academic: collectAcademic(project, t),
    price: showsPrice ? { label: t('ficha.precioAl', { fecha: today }), amount: formatPrice(unit.price!, currency, locale) } : null,
    askPrice: !showsPrice && typeConfig.showLeads,
    plans: planRows,
    plansNote: planRows.length > 0 ? t('ficha.plan.nota', { fecha: today }) : null,
    qrUrl: ref ? `${input.unitUrl}?ref=${encodeURIComponent(ref)}` : input.unitUrl,
    qrLead,
    whatsapp: digits ? { label: formatPhoneForDisplay(digits), href: `https://wa.me/${digits}` } : null,
    accent: themeOf(project).accent,
    theme: themeOf(project),
    draft: input.isDraft,
    generatedOn: today,
    labels: {
      datos: t('ficha.datos'),
      comodidades: t('ficha.comodidades'),
      ambientes: t('ficha.ambientes'),
      otrasPlantas: t('ficha.otrasPlantas'),
      galeria: t('ficha.galeria'),
      planes: t('ficha.planes'),
      amenities: t('ficha.amenities'),
      entorno: t('ficha.entorno'),
      verMapa: t('ficha.verMapa'),
      fichaProyecto: t('ficha.fichaProyecto'),
      consultaPrecio: t('ficha.consultaPrecio'),
      borrador: t('ficha.borrador'),
      legal: t('ficha.legal'),
      precioConPlan: t('ficha.precioConPlan'),
      generadaEl: t('ficha.generadaEl', { fecha: today }),
      documento: t('ficha.documento', { unidad: unit.name, proyecto: project.name }),
    },
    imageUrls: {
      hero,
      plan,
      gallery: collectGallery(unit, building, hero, plan, t, locale),
      extraPlans: collectExtraPlans(unit, plan, t, locale),
    },
  };
}

import type { Locale } from '@/lib/i18n/locales';
import { etiquetaCatalogo } from '@/lib/i18n/catalogo';
import type { Unit, Room, RoomKind, ParkingSpot, UnitParkingSpot, UnitCategory, ViewDirection } from '@/types';
import { VIEW_DIRECTIONS, directionLabel } from '@/lib/floor-views';

// Utilidades de unidades usadas en todo el sitio (producción y admin) —
// antes vivían en data/mockData.ts, que en realidad es solo datos de
// demo; separadas acá para que el nombre del archivo no confunda.

// Nota: recibe la lista de unidades como parámetro (en vez de leer un
// array del módulo) para poder reusarse tanto con datos mock como con
// las unidades ya traídas de Supabase (ver data/project-repository.ts).
export function getUnitsByBuildingAndFloor(unitList: Unit[], buildingId: string, floor: number): Unit[] {
  return unitList.filter(u => u.buildingId === buildingId && u.floor === floor);
}

// Locale por moneda para que el separador de miles/decimales y la posición
// del símbolo salgan como se esperan en cada mercado — USD sigue en
// 'en-US' (comportamiento de siempre) para no cambiarle el formato a las
// unidades ya cargadas que no tocaron este campo nuevo.
const CURRENCY_LOCALE: Record<string, string> = {
  USD: 'en-US',
  ARS: 'es-AR',
  EUR: 'de-DE',
  UYU: 'es-UY',
  BRL: 'pt-BR',
  CLP: 'es-CL',
  MXN: 'es-MX',
  COP: 'es-CO',
  PEN: 'es-PE',
};

// Monedas que ofrece el admin para una unidad; todas tienen locale en
// CURRENCY_LOCALE, así formatPrice las muestra con formato local.
export const UNIT_CURRENCIES = ['USD', 'ARS', 'EUR', 'UYU', 'BRL', 'CLP', 'MXN', 'COP', 'PEN'] as const;

// m² sin colas de float (80.00000001) y sin ceros de más.
export const fmtM2 = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Precio con el formato de su moneda. En el sitio en inglés (`siteLocale 'en'`)
 * siempre con separadores de EE. UU.: "$ 85.000.000" en pesos se leería mal.
 */
export function formatPrice(price: number, currency: string = 'USD', siteLocale: Locale = 'es'): string {
  const locale = siteLocale === 'en' ? 'en-US' : (CURRENCY_LOCALE[currency] ?? 'en-US');
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(price);
}

/**
 * Parsea el texto de un input de precio. Tres resultados distintos:
 * - `null`: vacío o solo espacios → sin precio, el sitio muestra "Consultar".
 * - `number`: precio válido (>= 0). Un "0" tipeado a propósito es 0.
 * - `undefined`: texto inválido (negativo, no numérico, no finito). NO es
 *   lo mismo que vacío: el que llama no debe guardar nada, si no se borraría
 *   un precio existente por un error de tipeo.
 */
export function parsePriceInput(raw: string): number | null | undefined {
  const t = raw.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * Para el onBlur de un input de precio. Devuelve `{ price }` si hay que
 * guardar, o `null` si no (sin cambios o texto inválido). Si es inválido
 * deja el campo con el valor guardado. Ojo: en `type="number"` el browser
 * reporta value === '' para texto imposible ("1e", "12-"); se detecta con
 * `validity.badInput` para no confundirlo con "vacío = Consultar".
 */
export function priceChangeFromInput(
  el: { value: string; validity: { badInput: boolean } },
  stored: number | null | undefined,
): { price: number | null } | null {
  const parsed = el.validity.badInput ? undefined : parsePriceInput(el.value);
  if (parsed === undefined) {
    el.value = String(stored ?? '');
    return null;
  }
  return parsed !== (stored ?? null) ? { price: parsed } : null;
}

export function getStatusLabel(status: string, locale: Locale = 'es'): string {
  const labels = locale === 'en'
    ? { available: 'Available', reserved: 'Reserved', sold: 'Sold' }
    : { available: 'Disponible para vender', reserved: 'Reservado', sold: 'Vendido' };
  return labels[status as keyof typeof labels] || status;
}

// Tipología de una unidad derivada de sus dormitorios — para casas, que no
// eligen de una lista fija (una casa puede tener 4, 5, 6+ dormitorios).
// Genera los mismos strings que ya usa el catálogo de departamentos para
// los primeros valores, así los filtros públicos agrupan bien.
export function deriveUnitType(bedrooms: number): string {
  const n = Math.max(0, Math.floor(bedrooms || 0));
  if (n === 0) return 'monoambiente';
  if (n === 1) return '1 dormitorio';
  return `${n} dormitorios`;
}

// ─── Categoría (vivienda / local comercial / cochera) ──────────────
// Una unidad que no es vivienda no tiene dormitorios, baños ni programa de
// ambientes: la ficha, la lista, el comparador y el SEO esconden esos datos
// con unitIsDwelling(). Su tipología es fija (TYPE_BY_CATEGORY), así los
// filtros y "unidades similares" la agrupan sin código especial.

export const UNIT_CATEGORY_LABEL: Record<UnitCategory, string> = {
  vivienda: 'Vivienda',
  comercial: 'Local comercial',
  cochera: 'Cochera',
};

// Color propio para lo que no es vivienda (en el plano y en las listas):
// así un local o una cochera no se confunde con un depto disponible. El
// estado sigue mandando cuando no está disponible (reservada/vendida).
export const CATEGORY_COLOR: Partial<Record<UnitCategory, string>> = {
  comercial: '#3B82F6',
  cochera: '#8B5CF6',
};
// Versión oscura, para texto chico sobre blanco (contraste).
export const CATEGORY_INK: Partial<Record<UnitCategory, string>> = {
  comercial: '#1D4ED8',
  cochera: '#6D28D9',
};
export const CATEGORY_SHORT: Partial<Record<UnitCategory, string>> = {
  comercial: 'Local',
  cochera: 'Cochera',
};

const UNIT_CATEGORY_LABEL_EN: Record<UnitCategory, string> = {
  vivienda: 'Residence',
  comercial: 'Commercial unit',
  cochera: 'Parking space',
};
const CATEGORY_SHORT_EN: Partial<Record<UnitCategory, string>> = { comercial: 'Retail', cochera: 'Parking' };

export function unitCategoryLabel(c: UnitCategory, locale: Locale = 'es'): string {
  return (locale === 'en' ? UNIT_CATEGORY_LABEL_EN : UNIT_CATEGORY_LABEL)[c];
}

export function categoryShortLabel(c: UnitCategory, locale: Locale = 'es'): string | undefined {
  return (locale === 'en' ? CATEGORY_SHORT_EN : CATEGORY_SHORT)[c];
}

const TYPE_BY_CATEGORY: Partial<Record<UnitCategory, string>> = {
  comercial: 'local comercial',
  cochera: 'cochera',
};

export function unitCategory(u: { category?: UnitCategory | null }): UnitCategory {
  return u.category ?? 'vivienda';
}

export function unitIsDwelling(u: { category?: UnitCategory | null }): boolean {
  return unitCategory(u) === 'vivienda';
}

// Tipología a guardar: la fija de la categoría, o la elegida si es vivienda.
export function typeForCategory(category: UnitCategory, dwellingType: string): string {
  return TYPE_BY_CATEGORY[category] ?? dwellingType;
}

// ─── Orientación ───────────────────────────────────────────────────
// Se carga en un solo lugar: la brújula del paso "Datos" (para casa).
// Se guarda en units.orientation como los grados hacia donde MIRA la
// unidad (texto, ej. "45"). Valores viejos son un cardinal libre ("NE").

const CARDINALS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];

export function bearingToCardinal(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  return CARDINALS_8[Math.round(norm / 45) % 8];
}

// Devuelve los grados de mira (para el visor 360° / indicador de sol) y el
// cardinal para mostrar. Un valor viejo no numérico se toma como cardinal.
export function parseOrientation(raw: string | null | undefined): { degrees?: number; cardinal?: string } {
  if (!raw) return {};
  const n = Number(raw);
  if (Number.isFinite(n) && raw.trim() !== '') {
    const deg = ((n % 360) + 360) % 360;
    return { degrees: deg, cardinal: bearingToCardinal(deg) };
  }
  return { cardinal: raw };
}

// Para mostrar: "Oeste" en vez de "O" o "270". Un texto libre que no es
// un rumbo de los 8 se muestra tal cual.
export function orientationLabel(raw: string | null | undefined, locale: Locale = 'es'): string {
  const cardinal = parseOrientation(raw).cardinal?.trim();
  if (!cardinal) return '';
  const code = cardinal.toUpperCase();
  return (VIEW_DIRECTIONS as string[]).includes(code) ? directionLabel(code as ViewDirection, locale) : cardinal;
}

// Etiqueta para mostrar una tipología cualquiera (conocida o derivada) —
// reemplaza al viejo Record exhaustivo, que se rompía apenas aparecía un
// valor fuera del enum (ej. "5 dormitorios").
export function unitTypeLabel(type: string, locale: Locale = 'es'): string {
  if (!type) return '';
  const t = etiquetaCatalogo(type, locale);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// Pluralización simple en español: "Unidad"→"Unidades", "Lote"→"Lotes",
// "Casa"→"Casas", "Espacio"→"Espacios", "Dúplex"→"Dúplex" (invariante) —
// un "+s" liso rompe cualquier palabra que termine en consonante (daba
// "UNIDADS"). Usada para pluralizar unitLabel/buildingLabel donde haga falta.
export function pluralize(word: string, locale: Locale = 'es'): string {
  if (locale === 'en') return pluralizeEn(word);
  const last = word.slice(-1).toLowerCase();
  if ('aeiouáéíóú'.includes(last)) return `${word}s`;
  if (last === 's' || last === 'x') return word;
  return `${word}es`;
}

/** Plural inglés de las etiquetas del sitio (Unit, Lot, House, Duplex, Phase...). */
function pluralizeEn(word: string): string {
  if (/(s|x|z|ch|sh)$/i.test(word)) return `${word}es`;
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

// ─── Programa de ambientes de una casa ─────────────────────────────

export const ROOM_KIND_LABEL: Record<RoomKind, string> = {
  bedroom: 'Dormitorio',
  bathroom: 'Baño',
  kitchen: 'Cocina',
  living: 'Living',
  dining: 'Comedor',
  studio: 'Escritorio',
  laundry: 'Lavadero',
  storage: 'Depósito',
  other: 'Ambiente',
};

const ROOM_KIND_LABEL_EN: Record<RoomKind, string> = {
  bedroom: 'Bedroom',
  bathroom: 'Bathroom',
  kitchen: 'Kitchen',
  living: 'Living room',
  dining: 'Dining room',
  studio: 'Study',
  laundry: 'Laundry room',
  storage: 'Storage room',
  other: 'Room',
};

export function roomKindLabel(kind: RoomKind, locale: Locale = 'es'): string {
  return (locale === 'en' ? ROOM_KIND_LABEL_EN : ROOM_KIND_LABEL)[kind];
}

// Características ofrecidas según el tipo de ambiente — así una cocina no
// muestra "En suite" ni un depósito "Con placard".
export const ROOM_FEATURES_BY_KIND: Record<RoomKind, string[]> = {
  bedroom: ['En suite', 'Con placard', 'Vestidor', 'Con balcón', 'Aire acondicionado'],
  bathroom: ['Con bañera', 'Con ducha', 'Toilette', 'Doble bacha'],
  kitchen: ['Isla', 'Desayunador', 'Integrada al living', 'Con lavadero'],
  living: ['Con balcón', 'Con hogar', 'Doble altura', 'Aire acondicionado'],
  dining: ['Integrado al living', 'Con balcón'],
  studio: ['Con placard', 'Con balcón', 'Aire acondicionado'],
  laundry: ['Con pileta', 'Con guardado'],
  storage: [],
  other: ['Con balcón', 'Aire acondicionado'],
};

export function roomFeatureOptions(kind: RoomKind | undefined): string[] {
  return ROOM_FEATURES_BY_KIND[kind ?? 'other'] ?? [];
}

// ─── Comodidades de una casa (Unit.features) ────────────────────────
// Lista libre de tags — agregar una opción nueva es sumarla acá, sin
// tocar la base (la columna es text[]). Se muestra como chips agrupados
// en el form de "Datos" y en el visor público.
export const UNIT_FEATURE_GROUPS: { label: string; options: string[] }[] = [
  { label: 'Exteriores', options: ['Patio', 'Jardín', 'Pileta', 'Quincho', 'Parrilla', 'Terraza'] },
  { label: 'Climatización', options: ['Losa radiante', 'Radiadores', 'Tiro balanceado', 'Aire split', 'Aire central'] },
  { label: 'Otros', options: ['Amoblada', 'Semiamoblada', 'Cocina equipada', 'Gas natural', 'Apto crédito'] },
];

export const ALL_UNIT_FEATURES: string[] = UNIT_FEATURE_GROUPS.flatMap(g => g.options);

// Estado / antigüedad de la casa.
export const UNIT_CONDITION_OPTIONS: { value: NonNullable<Unit['condition']>; label: string }[] = [
  { value: 'a_estrenar', label: 'A estrenar' },
  { value: 'en_construccion', label: 'En construcción' },
  { value: 'en_pozo', label: 'En pozo' },
  { value: 'usada', label: 'Usada' },
];

const UNIT_CONDITION_EN: Record<NonNullable<Unit['condition']>, string> = {
  a_estrenar: 'Brand new',
  en_construccion: 'Under construction',
  en_pozo: 'Pre-construction',
  usada: 'Resale',
};

export function unitConditionLabel(condition: Unit['condition'] | null | undefined, locale: Locale = 'es'): string {
  if (locale === 'en') return condition ? UNIT_CONDITION_EN[condition] ?? '' : '';
  return UNIT_CONDITION_OPTIONS.find(o => o.value === condition)?.label ?? '';
}

// "2 cocheras (1 cubierta, 1 descubierta)" — usa el desglose si está, y si
// no cae al par viejo garageSpaces/garageType.
export function cocheraLabel(
  u: Partial<Pick<Unit, 'garageSpaces' | 'garageType' | 'garageCovered' | 'garageUncovered'>>,
  locale: Locale = 'es',
): string {
  const cov = u.garageCovered ?? 0;
  const unc = u.garageUncovered ?? 0;
  const total = cov + unc || u.garageSpaces || 0;
  if (total === 0) return '';
  if (locale === 'en') {
    const s = (n: number) => (n === 1 ? '' : 's');
    const noun = `${total} parking space${s(total)}`;
    if (cov > 0 && unc > 0) return `${noun} (${cov} covered, ${unc} uncovered)`;
    if (cov > 0) return `${total} covered parking space${s(total)}`;
    if (unc > 0) return `${total} uncovered parking space${s(total)}`;
    return noun;
  }
  const noun = `${total} cochera${total !== 1 ? 's' : ''}`;
  if (cov > 0 && unc > 0) return `${noun} (${cov} cubierta${cov !== 1 ? 's' : ''}, ${unc} descubierta${unc !== 1 ? 's' : ''})`;
  if (cov > 0) return `${noun} cubierta${cov !== 1 ? 's' : ''}`;
  if (unc > 0) return `${noun} descubierta${unc !== 1 ? 's' : ''}`;
  return u.garageType ? `${noun} (${u.garageType})` : noun;
}

// Cocheras de la unidad que se pueden mostrar en el sitio público: hace
// falta la forma dibujada Y el plano del piso de cocheras al que apunta
// (que lo resuelve mapProject en data/project-repository.ts). Una cochera
// marcada sobre un piso al que después le sacaron el plano no se puede
// pintar, así que no cuenta.
export function drawnParkingSpots(spots: UnitParkingSpot[] | null | undefined): UnitParkingSpot[] {
  return (spots ?? []).filter(s => !!s.planImage && (s.polygon?.length ?? 0) >= 3);
}

// Al duplicar un edificio o un proyecto entero (app/api/admin/buildings/[id]/
// duplicate y app/api/admin/projects/[id]/duplicate) cada unidad copiada
// necesita que su(s) cochera(s) apunten al piso YA DUPLICADO, no al piso
// original — si no, la unidad copiada y la original terminan señalando el
// mismo espacio físico del subsuelo. `floorIdMap` es el mismo Map viejo→nuevo
// que esos endpoints arman para remapear floor_id. Un floorId que no esté en
// el mapa (spot huérfano de un piso ya borrado) se descarta en vez de copiarse
// roto.
export function remapParkingSpotFloors(
  spots: ParkingSpot[] | null | undefined,
  floorIdMap: Map<string, string>
): ParkingSpot[] {
  const out: ParkingSpot[] = [];
  for (const spot of spots ?? []) {
    const newFloorId = floorIdMap.get(spot.floorId);
    if (newFloorId) out.push({ ...spot, floorId: newFloorId });
  }
  return out;
}

// Las cocheras agrupadas por piso: un depto puede tener dos espacios en el
// mismo subsuelo (un solo plano) o en subsuelos distintos (un plano cada
// uno, con selector).
export function parkingFloorGroups(
  spots: UnitParkingSpot[] | null | undefined
): { floorId: string; label: string; planImage: string; spots: UnitParkingSpot[] }[] {
  const groups: { floorId: string; label: string; planImage: string; spots: UnitParkingSpot[] }[] = [];
  for (const spot of drawnParkingSpots(spots)) {
    const existing = groups.find(g => g.floorId === spot.floorId);
    if (existing) existing.spots.push(spot);
    else groups.push({ floorId: spot.floorId, label: spot.floorLabel || 'Cocheras', planImage: spot.planImage!, spots: [spot] });
  }
  return groups;
}

// Todos los ambientes de una unidad — la planta baja (rooms) más los de
// cada planta extra (levels[].rooms). Para casas de 2+ pisos, los conteos
// y el display público tienen que sumar todas las plantas, no solo la baja.
export function allProgramRooms(
  rooms: Room[] | null | undefined,
  levels?: { rooms: Room[] }[] | null,
): Room[] {
  return [...(rooms ?? []), ...((levels ?? []).flatMap(l => l.rooms ?? []))];
}

// Un ambiente "cuenta" para el programa solo si tiene tipo asignado — los
// que vienen del delimitador viejo (nombre + polígono, sin kind) no.
export function hasRoomProgram(rooms: Room[] | null | undefined): boolean {
  return (rooms ?? []).some(r => !!r.kind);
}

// Conteos por tipo de ambiente — la fuente de verdad cuando hay programa
// cargado (reemplaza a los contadores planos bedrooms/bathrooms/etc.).
export function roomCounts(rooms: Room[] | null | undefined) {
  const r = rooms ?? [];
  const n = (k: RoomKind) => r.filter(x => x.kind === k).length;
  return {
    bedrooms: n('bedroom'),
    bathrooms: n('bathroom'),
    living: n('living'),
    kitchen: n('kitchen'),
    // "otros" = todo lo que no es dormitorio/baño/living/cocina
    other: r.filter(x => x.kind && !['bedroom', 'bathroom', 'living', 'kitchen'].includes(x.kind)).length,
  };
}

// Genera un programa de ambientes a partir de los contadores planos de una
// unidad — para migrar una casa vieja (o el esqueleto recién creado) sin
// que el usuario tenga que tipear cada ambiente de cero. Devuelve [] si no
// hay nada que generar.
export function synthesizeRoomProgram(u: {
  bedrooms?: number; bathrooms?: number; livingRooms?: number; kitchens?: number;
  otherRoomsCount?: number; otherRoomsDescription?: string;
}): Room[] {
  const out: Room[] = [];
  let i = 0;
  const push = (kind: RoomKind, name: string) => out.push({ id: `r-syn-${i++}`, name, kind });
  const many = (kind: RoomKind, count: number, base: string) => {
    const c = Math.max(0, Math.floor(count || 0));
    if (c === 1) push(kind, base);
    else for (let k = 1; k <= c; k++) push(kind, `${base} ${k}`);
  };
  many('bedroom', u.bedrooms ?? 0, 'Dormitorio');
  many('bathroom', Math.round(u.bathrooms ?? 0), 'Baño');
  many('living', u.livingRooms ?? 0, 'Living');
  many('kitchen', u.kitchens ?? 0, 'Cocina');
  const otherName = u.otherRoomsDescription?.trim();
  many('other', u.otherRoomsCount ?? 0, otherName || 'Ambiente');
  return out;
}

export function getStatusColor(status: string): string {
  return { available: '#22c55e', reserved: '#eab308', sold: '#ef4444' }[status] || '#94a3b8';
}

// Score de similitud (0-100) entre dos unidades, para ordenar el picker
// del comparador por "parecido" a la unidad que se está viendo. Pondera
// m² total (lo que más pesa a la hora de comparar dos deptos), dormitorios,
// baños y tipología — nada de esto requiere datos que no tengamos ya.
export function similarityScore(a: Unit, b: Unit): number {
  // Un local o una cochera no se compara con un depto.
  if (unitCategory(a) !== unitCategory(b)) return 0;
  const areaScore = a.totalArea > 0 && b.totalArea > 0
    ? Math.max(0, 1 - Math.abs(a.totalArea - b.totalArea) / Math.max(a.totalArea, b.totalArea))
    : 0;
  const bedroomsScore = Math.max(0, 1 - Math.abs(a.bedrooms - b.bedrooms) / 3);
  const bathroomsScore = Math.max(0, 1 - Math.abs(a.bathrooms - b.bathrooms) / 3);
  const typeScore = a.type === b.type ? 1 : 0;

  const total = areaScore * 0.5 + bedroomsScore * 0.2 + bathroomsScore * 0.15 + typeScore * 0.15;
  return Math.round(total * 100);
}

// ¿Las partes de la superficie (interior, balcón, exterior…) no suman el
// total declarado? Solo un aviso: si falta el total o no hay ninguna parte
// cargada no hay nada que comparar. La tolerancia absorbe redondeos.
export function areaMismatch(total: number | null, parts: (number | null)[], tolerance = 0.5): boolean {
  if (total == null || !(total > 0)) return false;
  const sum = parts.reduce<number>((acc, p) => acc + (p ?? 0), 0);
  return sum > 0 && Math.abs(sum - total) > tolerance;
}

/**
 * Galería principal de la unidad: fotos cargadas en la galería + fotos de los
 * ambientes del plano (planta baja y niveles extra), sin duplicados.
 */
export function unitGalleryImages(unit: Pick<Unit, 'galleryImages' | 'rooms' | 'levels'>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (url: string | null | undefined) => {
    const clean = url?.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };
  for (const img of unit.galleryImages ?? []) push(img);
  for (const room of allProgramRooms(unit.rooms, unit.levels)) {
    push(room.imageUrl);
    for (const img of room.images ?? []) push(img);
  }
  return out;
}

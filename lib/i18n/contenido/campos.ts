// Qué texto de la desarrolladora se traduce, y con qué clave estable.
//
// Un solo recorrido del Project define los campos traducibles: el extractor
// (qué mandar a la IA, qué listar en el panel) y el aplicador
// (localizarProyecto) lo usan los dos, así nunca discrepan en las claves.
// Sin imports de next/react. Tolerante a jsonb viejos o rotos.
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)
import { createHash } from 'node:crypto';
import type { Project, TourData, Room } from '@/types';
import type { FinancingPlan } from '@/lib/financing';
import { etiquetaCatalogo, etiquetaPiso } from '@/lib/i18n/catalogo';

export type Seccion = 'proyecto' | 'sitio' | 'obra' | 'amenities' | 'unidades' | 'pisos' | 'recorridos' | 'ubicacion' | 'otros';

/** Un texto traducible: `contexto` es la etiqueta que ve el panel (en castellano). */
export type Campo = { clave: string; texto: string; seccion: Seccion; contexto: string };

type Visitar = (c: Campo, poner: (nuevo: string) => void) => void;

/** Huella del texto en castellano del que salió una traducción (sha-256, hex). */
export function huella(texto: string): string {
  return createHash('sha256').update(texto, 'utf8').digest('hex');
}

const TIENE_LETRA = /\p{L}/u;
/** Un texto se traduce solo si tiene algo y alguna letra ("2027" o "12/2027" no). */
export function esTraducible(t: string): boolean {
  return !!t.trim() && TIENE_LETRA.test(t);
}
const lista = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);
const objeto = <T extends object>(x: unknown): T | undefined => (x && typeof x === 'object' ? (x as T) : undefined);

/**
 * Llama a `visitar` por cada texto traducible de `p`. `poner` escribe sobre el
 * objeto recorrido: el aplicador le pasa un clon.
 */
export function recorrerTraducibles(p: Project, visitar: Visitar): void {
  // Visita un campo de texto de `obj` si tiene algo que traducir.
  const campo = <O extends object>(obj: O | undefined, prop: keyof O, clave: string, seccion: Seccion, contexto: string) => {
    if (!obj) return;
    const texto = obj[prop];
    if (typeof texto !== 'string' || !esTraducible(texto)) return;
    visitar({ clave, texto, seccion, contexto }, (nuevo) => { (obj as Record<keyof O, unknown>)[prop] = nuevo; });
  };

  // ── Proyecto ──
  campo(p, 'description', 'proyecto:description', 'proyecto', 'Proyecto · Descripción');
  campo(p, 'tagline', 'proyecto:tagline', 'proyecto', 'Proyecto · Bajada');
  lista<Project['beforeAfter'][number]>(p.beforeAfter).forEach((par, i) =>
    campo(objeto<typeof par>(par), 'label', `antesdespues:${i}:label`, 'proyecto', `Antes y después ${i + 1}`));

  // ── Bloques del sitio (themeConfig) ──
  const tc = objeto<NonNullable<Project['themeConfig']>>(p.themeConfig);
  if (tc) {
    lista<{ question: string; answer: string }>(tc.faqItems).forEach((f, i) => {
      const o = objeto<typeof f>(f);
      campo(o, 'question', `sitio:faq:${i}:question`, 'sitio', `Preguntas frecuentes ${i + 1} · Pregunta`);
      campo(o, 'answer', `sitio:faq:${i}:answer`, 'sitio', `Preguntas frecuentes ${i + 1} · Respuesta`);
    });
    lista<{ category: string; detail: string }>(tc.qualitiesItems).forEach((q, i) => {
      const o = objeto<typeof q>(q);
      campo(o, 'category', `sitio:calidad:${i}:category`, 'sitio', `Calidades ${i + 1} · Rubro`);
      campo(o, 'detail', `sitio:calidad:${i}:detail`, 'sitio', `Calidades ${i + 1} · Detalle`);
    });
    lista<{ kicker: string; title: string; detail?: string }>(tc.highlightsItems).forEach((h, i) => {
      const o = objeto<typeof h>(h);
      campo(o, 'kicker', `sitio:destacado:${i}:kicker`, 'sitio', `Diferenciales ${i + 1} · Antetítulo`);
      campo(o, 'title', `sitio:destacado:${i}:title`, 'sitio', `Diferenciales ${i + 1} · Título`);
      campo(o, 'detail', `sitio:destacado:${i}:detail`, 'sitio', `Diferenciales ${i + 1} · Detalle`);
    });
    lista<{ label: string; value: string; note?: string }>(tc.paymentPlanItems).forEach((s, i) => {
      const o = objeto<typeof s>(s);
      campo(o, 'label', `sitio:plan:${i}:label`, 'sitio', `Plan de pagos ${i + 1} · Etapa`);
      campo(o, 'value', `sitio:plan:${i}:value`, 'sitio', `Plan de pagos ${i + 1} · Valor`);
      campo(o, 'note', `sitio:plan:${i}:note`, 'sitio', `Plan de pagos ${i + 1} · Nota`);
    });
    campo(tc, 'paymentPlanNote', 'sitio:planNota', 'sitio', 'Plan de pagos · Nota general');
    const video = objeto<NonNullable<typeof tc.videoBlock>>(tc.videoBlock);
    campo(video, 'title', 'sitio:video:title', 'sitio', 'Video · Título');
    campo(video, 'caption', 'sitio:video:caption', 'sitio', 'Video · Bajada');
  }

  // ── Recorridos 360° ──
  const tour = (t: TourData | undefined, prefijo: string, donde: string) => {
    lista<TourData['nodes'][number]>(objeto<TourData>(t)?.nodes).forEach((n0) => {
      const n = objeto<typeof n0>(n0);
      if (!n) return;
      const base = `${prefijo}:${n.id}`;
      const ctx = `Recorrido ${donde} · ${n.name || 'Escena'}`;
      campo(n, 'name', `${base}:name`, 'recorridos', `${ctx} · Nombre`);
      campo(n, 'note', `${base}:note`, 'recorridos', `${ctx} · Cartel`);
      campo(n, 'viewLabel', `${base}:viewLabel`, 'recorridos', `${ctx} · Nombre de la vista`);
      lista<NonNullable<typeof n.linkHotspots>[number]>(n.linkHotspots).forEach((h, i) =>
        campo(objeto<typeof h>(h), 'label', `${base}:link:${i}:label`, 'recorridos', `${ctx} · Flecha ${i + 1}`));
      lista<NonNullable<typeof n.infoHotspots>[number]>(n.infoHotspots).forEach((h, i) => {
        const o = objeto<typeof h>(h);
        campo(o, 'title', `${base}:info:${i}:title`, 'recorridos', `${ctx} · Punto ${i + 1} · Título`);
        campo(o, 'description', `${base}:info:${i}:description`, 'recorridos', `${ctx} · Punto ${i + 1} · Texto`);
      });
    });
  };
  tour(p.commonAreasTour, 'tour:proyecto', 'de espacios comunes');

  // ── Avance de obra ──
  const obra = objeto<NonNullable<Project['constructionProgress']>>(p.constructionProgress);
  if (obra) {
    lista<{ id: string; label: string }>(obra.stages).forEach((e) =>
      campo(objeto<typeof e>(e), 'label', `obra:etapa:${e?.id}:label`, 'obra', `Etapa · ${e?.label ?? ''}`));
    campo(obra, 'deliveryEstimate', 'obra:entrega', 'obra', 'Entrega estimada');
    lista<NonNullable<typeof obra.updates>[number]>(obra.updates).forEach((u0) => {
      const u = objeto<typeof u0>(u0);
      if (!u) return;
      const ctx = `Novedad del ${u.date ?? ''}`;
      campo(u, 'title', `obra:novedad:${u.id}:title`, 'obra', `${ctx} · Título`);
      campo(u, 'body', `obra:novedad:${u.id}:body`, 'obra', `${ctx} · Texto`);
      campo(u, 'view', `obra:novedad:${u.id}:view`, 'obra', `${ctx} · Desde dónde`);
    });
  }

  // ── Edificios: pisos y recorrido propio ──
  lista<Project['buildings'][number]>(p.buildings).forEach((b) => {
    if (!objeto(b)) return;
    lista<Project['buildings'][number]['floors'][number]>(b.floors).forEach((f) => {
      if (!objeto(f)) return;
      const ctx = `Piso · ${b.name} · ${f.label || f.number}`;
      // Los nombres que genera la plataforma ("Piso 3", "PB") y los códigos
      // cortos ("L") los resuelve etiquetaPiso o quedan igual.
      const label = typeof f.label === 'string' ? f.label.trim() : '';
      if (label.length > 2 && etiquetaPiso(label, 'en') === label) campo(f, 'label', `piso:${f.id}:label`, 'pisos', `${ctx} · Nombre`);
      campo(f, 'floorKindDescription', `piso:${f.id}:descripcion`, 'pisos', `${ctx} · Descripción`);
    });
    tour(b.amenitiesTour, `tour:edificio:${b.id}`, `de ${b.name}`);
  });

  // ── Unidades ──
  const ambientes = (rooms: unknown, prefijo: string, ctx: string) => {
    lista<Room>(rooms).forEach((r0) => {
      const r = objeto<Room>(r0);
      if (!r) return;
      campo(r, 'name', `${prefijo}:ambiente:${r.id}:name`, 'unidades', `${ctx} · Ambiente ${r.name || ''} · Nombre`);
      campo(r, 'notes', `${prefijo}:ambiente:${r.id}:notes`, 'unidades', `${ctx} · Ambiente ${r.name || ''} · Nota`);
    });
  };
  lista<Project['units'][number]>(p.units).forEach((u) => {
    if (!objeto(u)) return;
    const prefijo = `unidad:${u.dbId}`;
    const ctx = `Unidad ${u.name}`;
    campo(u, 'otherRoomsDescription', `${prefijo}:otrosAmbientes`, 'unidades', `${ctx} · Otros ambientes`);
    ambientes(u.rooms, prefijo, ctx);
    lista<NonNullable<typeof u.levels>[number]>(u.levels).forEach((l0) => {
      const l = objeto<typeof l0>(l0);
      if (!l) return;
      campo(l, 'label', `${prefijo}:nivel:${l.id}:label`, 'unidades', `${ctx} · Planta ${l.label || ''} · Nombre`);
      ambientes(l.rooms, `${prefijo}:nivel:${l.id}`, `${ctx} · Planta ${l.label || ''}`);
    });
    tour(u.tourData, `tour:unidad:${u.dbId}`, `de la unidad ${u.name}`);
  });

  // ── Vista aérea ──
  lista<Project['aerialSlides'][number]>(p.aerialSlides).forEach((s, i) =>
    campo(objeto<typeof s>(s), 'label', `aerea:${s?.id}:label`, 'proyecto', `Vista aérea ${i + 1}`));

  // ── Amenities ──
  lista<Project['amenities'][number]>(p.amenities).forEach((a) => {
    if (!objeto(a)) return;
    const ctx = `Amenity · ${a.name}`;
    campo(a, 'name', `amenity:${a.id}:name`, 'amenities', `${ctx} · Nombre`);
    campo(a, 'description', `amenity:${a.id}:description`, 'amenities', `${ctx} · Descripción`);
    // Las categorías sugeridas van por el diccionario (etiquetaCatalogo).
    if (typeof a.category === 'string' && etiquetaCatalogo(a.category, 'en') === a.category) {
      campo(a, 'category', `amenity:${a.id}:category`, 'amenities', `${ctx} · Categoría`);
    }
    campo(a, 'location', `amenity:${a.id}:location`, 'amenities', `${ctx} · Ubicación`);
    lista<{ key: string; value: string }>(a.specs).forEach((s, i) => {
      const o = objeto<typeof s>(s);
      campo(o, 'key', `amenity:${a.id}:spec:${i}:key`, 'amenities', `${ctx} · Dato ${i + 1} · Nombre`);
      campo(o, 'value', `amenity:${a.id}:spec:${i}:value`, 'amenities', `${ctx} · Dato ${i + 1} · Valor`);
    });
  });

  // ── Puntos de interés ──
  lista<Project['pointsOfInterest'][number]>(p.pointsOfInterest).forEach((poi) => {
    if (!objeto(poi)) return;
    campo(poi, 'description', `poi:${poi.id}:description`, 'ubicacion', `Lugar cercano · ${poi.name} · Descripción`);
    campo(poi, 'distanceLabel', `poi:${poi.id}:distancia`, 'ubicacion', `Lugar cercano · ${poi.name} · Distancia`);
  });

  // ── BIM y equipo ──
  lista<Project['bimModels'][number]>(p.bimModels).forEach((m) => {
    if (!objeto(m)) return;
    campo(m, 'title', `bim:${m.id}:title`, 'otros', `Modelo BIM · ${m.title} · Título`);
    campo(m, 'description', `bim:${m.id}:description`, 'otros', `Modelo BIM · ${m.title} · Descripción`);
  });
  lista<Project['collaborators'][number]>(p.collaborators).forEach((c) =>
    campo(objeto<typeof c>(c), 'contribution', `colaborador:${c?.handle}:contribution`, 'otros', `Equipo · ${c?.displayName ?? ''} · Aporte`));
}

export function extraerTraducibles(p: Project): Campo[] {
  const campos: Campo[] = [];
  recorrerTraducibles(p, (c) => campos.push(c));
  return campos;
}

/** Nombre y nota de los planes de pago de la calculadora (viven en calculator_settings, no en el Project). */
export function recorrerPlanes(planes: FinancingPlan[], visitar: Visitar): void {
  for (const plan of lista<FinancingPlan>(planes)) {
    const o = objeto<FinancingPlan>(plan);
    if (!o) continue;
    for (const [prop, nombre] of [['name', 'Nombre'], ['note', 'Nota']] as const) {
      const texto = o[prop];
      if (typeof texto !== 'string' || !esTraducible(texto)) continue;
      visitar(
        { clave: `plan:${o.id}:${prop}`, texto, seccion: 'otros', contexto: `Plan de pago · ${o.name} · ${nombre}` },
        (nuevo) => { o[prop] = nuevo; },
      );
    }
  }
}

export function extraerPlanes(planes: FinancingPlan[]): Campo[] {
  const campos: Campo[] = [];
  recorrerPlanes(planes, (c) => campos.push(c));
  return campos;
}

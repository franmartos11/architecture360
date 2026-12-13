import { describe, it, expect } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import sharp from 'sharp';
import { renderToBuffer } from '@react-pdf/renderer';
import { getProjectTypeConfig } from '@/lib/project-types';
import { newPlan } from '@/lib/financing';
import type { Project, Unit } from '@/types';
import type { Locale } from '@/lib/i18n/locales';
import { buildFichaContent } from './content';
import { qrPng } from './qr';
import { FichaDocument } from './FichaDocument';

const project = { id: 'p', slug: 'x', name: 'Torre Sol', location: 'Nueva Córdoba, Córdoba', projectType: 'edificio', saleMode: 'venta', themeConfig: { presetKey: 'editorial' }, whatsappNumber: '5493514556677' } as unknown as Project;
const unit = {
  id: 'N01-07', dbId: 'x', name: 'N01-07', modelName: 'DUET 106 JARDIN', buildingId: 'b', floorId: 'f', floor: 1, type: '2amb',
  totalArea: 106, innerArea: 90, balconyArea: 12, externalArea: 16, bedrooms: 2, bathrooms: 1, hasServiceRoom: true,
  price: 145000, currency: 'USD', status: 'available', orientation: 'NE', garageSpaces: 1, ceilingHeight: 2.7,
} as unknown as Unit;
const plans = [
  { ...newPlan(), id: 'a', name: 'Plan 36 cuotas' },
  { ...newPlan(), id: 'b', name: 'Contado', downPaymentPct: 100, installments: 0, installmentsPct: 0, boosts: 0, boostsPct: 0, priceAdjustmentPct: -10, index: 'ninguno' as const },
  { ...newPlan(), id: 'c', name: 'Plan 60 cuotas', installments: 60 },
];
const UNIT_URL = 'https://torre-sol.atrium.app/edificio/torre-b/unidad/N01-07';

function content(p: Project = project, locale: Locale = 'es', isDraft = false) {
  return buildFichaContent({ project: p, unit, buildingName: 'Torre A', typeConfig: getProjectTypeConfig('edificio', 'venta', locale), plans, unitUrl: UNIT_URL, ref: 'inmo-sur', isDraft, now: new Date('2026-11-24T15:00:00Z'), locale });
}

/** Todo el texto del árbol (sin dibujar el PDF). */
function texts(node: ReactNode, out: string[] = []): string[] {
  if (typeof node === 'string' || typeof node === 'number') out.push(String(node));
  else if (Array.isArray(node)) node.forEach(n => texts(n, out));
  else if (isValidElement<Record<string, unknown>>(node)) texts(node.props.children as ReactNode, out);
  return out;
}

function findAll(node: ReactNode, pred: (el: ReactElement<Record<string, unknown>>) => boolean, out: ReactElement<Record<string, unknown>>[] = []) {
  if (Array.isArray(node)) node.forEach(n => findAll(n, pred, out));
  else if (isValidElement<Record<string, unknown>>(node)) {
    if (pred(node)) out.push(node);
    findAll(node.props.children as ReactNode, pred, out);
  }
  return out;
}

describe('FichaDocument', () => {
  it('una unidad típica (9 datos, render, plano y 3 planes) entra en una hoja', async () => {
    const img = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#88a' } }).jpeg().toBuffer();
    const c = content();
    expect(c.specs.length).toBeGreaterThanOrEqual(9);
    const buf = await renderToBuffer(<FichaDocument content={c} images={{ hero: img, plan: img }} qr={await qrPng(c.qrUrl)} />);
    const pages = buf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? [];
    expect(pages).toHaveLength(1);
  });

  it('con un nombre de proyecto muy largo la unidad típica sigue entrando en una hoja', async () => {
    const img = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#88a' } }).jpeg().toBuffer();
    const long = { ...project, name: 'Complejo Residencial Torres del Parque Sarmiento Etapa II — Edificio Norte y Amenities Premium Nueva Córdoba Barrio Jardín Espinosa' } as Project;
    const c = content(long);
    const buf = await renderToBuffer(<FichaDocument content={c} images={{ hero: img, plan: img }} qr={await qrPng(c.qrUrl)} />);
    const pages = buf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? [];
    expect(pages).toHaveLength(1);
  });

  it('la URL impresa no se corta con guiones', () => {
    const c = content();
    const tree = FichaDocument({ content: c, images: { hero: null, plan: null }, qr: Buffer.alloc(0) });
    const blocks = findAll(tree, el => findAll(el.props.children as ReactNode, x => x.props.src === c.qrUrl).length > 0 && !!el.props.hyphenationCallback);
    expect(blocks.length).toBeGreaterThan(0);
    const hyph = blocks[blocks.length - 1].props.hyphenationCallback as ((w: string) => string[]) | undefined;
    expect(hyph?.('edificio')).toEqual(['edificio']);
  });

  it('renderiza secciones ampliadas (comodidades, ambientes, amenities, galería y entorno)', async () => {
    const img = await sharp({ create: { width: 800, height: 500, channels: 3, background: '#88a' } }).jpeg().toBuffer();
    const richProject = {
      ...project,
      tagline: 'Viviendas luminosas frente al parque.',
      latitude: -31.42,
      longitude: -64.18,
      constructionProgress: { stages: [{ id: 's1', label: 'Terminaciones' }], currentStageId: 's1', percent: 75, deliveryEstimate: 'Diciembre 2027', updates: [] },
      amenities: [{ id: 'a1', name: 'Pileta', images: [] }, { id: 'a2', name: 'SUM', images: [] }],
      pointsOfInterest: [{ id: 'p1', name: 'Parque Sarmiento', category: 'entretenimiento', walkMinutes: 5 }],
    } as unknown as Project;
    const richUnit = {
      ...unit,
      features: ['Losa radiante', 'Apto crédito'],
      rooms: [{ id: 'r1', name: 'Living', area: 28, features: ['Balcón'] }],
    } as unknown as Unit;
    const c = buildFichaContent({
      project: richProject,
      unit: richUnit,
      buildingName: 'Torre A',
      typeConfig: getProjectTypeConfig('edificio', 'venta'),
      plans,
      unitUrl: UNIT_URL,
      ref: null,
      isDraft: false,
      now: new Date('2026-11-24T15:00:00Z'),
      locale: 'es',
    });
    const buf = await renderToBuffer(
      <FichaDocument
        content={c}
        images={{
          hero: img,
          plan: img,
          gallery: [{ data: img, caption: 'Vista desde Piso 1 (NE)' }],
          extraPlans: [{ data: img, label: 'Planta Alta' }],
        }}
        qr={await qrPng(c.qrUrl)}
      />
    );
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('los títulos y avisos salen del contenido: castellano como siempre, inglés en inglés', () => {
    const tree = (locale: Locale) => {
      const c = content({ ...project, latitude: -31.42, longitude: -64.18 } as Project, locale, true);
      return texts(FichaDocument({ content: { ...c, askPrice: true }, images: { hero: null, plan: null }, qr: Buffer.alloc(0) })).join('\n');
    };
    const es = tree('es');
    for (const s of ['Vista previa · proyecto sin publicar', 'Datos', 'Planes de pago', 'Precio con el plan', 'Entorno y ubicación',
      'Ver ubicación en Google Maps', 'Consultá el precio actual', 'Ficha generada el 24/11/2026',
      'Precios, disponibilidad y planes sujetos a cambios sin previo aviso. Imágenes ilustrativas.']) {
      expect(es).toContain(s);
    }
    const en = tree('en');
    for (const s of ['Preview · unpublished project', 'Details', 'Payment plans', 'Price with this plan', 'View on Google Maps',
      'Ask for the current price', 'Sheet generated on 11/24/2026']) {
      expect(en).toContain(s);
    }
    expect(en).not.toMatch(/Datos|Planes de pago|Ficha generada|Consultá/);
  });
});

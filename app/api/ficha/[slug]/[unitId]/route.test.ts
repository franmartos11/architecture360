import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/data/project-repository', () => ({ getSiteProject: vi.fn() }));
vi.mock('@/lib/ficha/images', () => ({ loadPdfImage: vi.fn() }));
vi.mock('@/lib/financing-server', () => ({ readFinancingPlans: vi.fn() }));
vi.mock('@/lib/project-canonical', () => ({ projectCanonical: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitOrRespond: vi.fn() }));
vi.mock('@/lib/request-ip', () => ({ clientIp: vi.fn(() => '1.2.3.4') }));
// El contenido real, espiado para ver qué textos van a la ficha.
vi.mock('@/lib/ficha/content', async (original) => {
  const m = await original<typeof import('@/lib/ficha/content')>();
  return { ...m, buildFichaContent: vi.fn(m.buildFichaContent) };
});

import { getSiteProject } from '@/data/project-repository';
import { loadPdfImage } from '@/lib/ficha/images';
import { readFinancingPlans } from '@/lib/financing-server';
import { projectCanonical } from '@/lib/project-canonical';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { NextResponse } from 'next/server';
import { newPlan } from '@/lib/financing';
import type { Project, Unit } from '@/types';
import { buildFichaContent } from '@/lib/ficha/content';
import { huella } from '@/lib/i18n/contenido/campos';
import { GET } from './route';

const UNIT_ID = '11111111-1111-4111-8111-111111111111';

const unit: Unit = {
  id: 'N01-07', dbId: UNIT_ID, name: 'N01-07', modelName: 'DUET 106', buildingId: 'b1', floorId: 'f3', floor: 3,
  type: '2amb' as Unit['type'], totalArea: 106, innerArea: 90, balconyArea: 0, externalArea: 16,
  bedrooms: 2, bathrooms: 1, hasServiceRoom: false, price: 100000, currency: 'USD', status: 'available',
  interiorImageUrl: 'https://abc.supabase.co/a.webp', technicalPlanUrl: 'https://abc.supabase.co/p.svg',
};

const project = {
  id: 'p1', slug: 'torre-sol', name: 'Torre Sol', description: '', location: 'Córdoba', masterplanImage: '', locales: ['es'],
  projectType: 'edificio', saleMode: 'venta', processGallery: [], beforeAfter: [], collaborators: [], aerialSlides: [],
  buildings: [{ id: 'b1', name: 'Torre A', floors: [], totalFloors: 10 }],
  units: [unit], amenities: [], pointsOfInterest: [], bimModels: [],
} as unknown as Project;

const call = (unitId: string, qs = '') =>
  GET(new Request(`http://localhost/api/ficha/torre-sol/${unitId}${qs}`), { params: Promise.resolve({ slug: 'torre-sol', unitId }) });

// Como el navegador: si la ruta redirige al link con la versión, lo sigue.
const download = async (unitId: string, qs = '') => {
  const first = await call(unitId, qs);
  if (first.status !== 307) return first;
  const loc = first.headers.get('location')!;
  return call(unitId, loc.slice(loc.indexOf('?')));
};

const bodyStart = async (res: Response) => Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString('latin1');

describe('GET /api/ficha/[slug]/[unitId]', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.mocked(getSiteProject).mockReset().mockResolvedValue({ project, isDraftPreview: false, canPublish: false });
    vi.mocked(loadPdfImage).mockReset().mockResolvedValue(null);
    vi.mocked(readFinancingPlans).mockReset().mockResolvedValue([]);
    vi.mocked(projectCanonical).mockReset().mockResolvedValue('https://torre.atrium.app/edificio/b1/unidad/N01-07');
    vi.mocked(rateLimitOrRespond).mockReset().mockResolvedValue(null);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('límite por IP: 429 sin armar nada', async () => {
    vi.mocked(rateLimitOrRespond).mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 429 }));
    const res = await download(UNIT_ID);
    expect(res.status).toBe(429);
    expect(loadPdfImage).not.toHaveBeenCalled();
    expect(rateLimitOrRespond).toHaveBeenCalledWith(expect.objectContaining({ key: 'ficha:ip:1.2.3.4' }), expect.any(String));
  });

  it('la redirección a la versión no cuenta para el límite ni arma nada', async () => {
    const res = await call(UNIT_ID, '?ref=inmo-sur');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toMatch(new RegExp(`^/api/ficha/torre-sol/${UNIT_ID}\\?ref=inmo-sur&v=[0-9a-f]{16}$`));
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(rateLimitOrRespond).not.toHaveBeenCalled();
    expect(loadPdfImage).not.toHaveBeenCalled();
  });

  it('versión vieja o inventada: redirige a la de ahora', async () => {
    const res = await call(UNIT_ID, '?v=deadbeefdeadbeef');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).not.toContain('deadbeef');
  });

  it('la versión cambia con los datos de la ficha y con el ref', async () => {
    const v = async (qs = '') => (await call(UNIT_ID, qs)).headers.get('location')!.match(/v=([0-9a-f]+)/)![1];
    const base = await v();
    expect(await v()).toBe(base);
    expect(await v('?ref=inmo-sur')).not.toBe(base);
    vi.mocked(getSiteProject).mockResolvedValue({ project: { ...project, units: [{ ...unit, price: 120000 }] }, isDraftPreview: false, canPublish: false });
    expect(await v()).not.toBe(base);
  });
  afterEach(() => errorSpy.mockRestore());

  it('código en vez de uuid: 404 sin cargar el proyecto', async () => {
    const res = await call('N01-07');
    expect(res.status).toBe(404);
    expect(getSiteProject).not.toHaveBeenCalled();
  });

  it('proyecto inexistente o borrador ajeno: 404', async () => {
    vi.mocked(getSiteProject).mockResolvedValue(undefined);
    expect((await call(UNIT_ID)).status).toBe(404);
  });

  it('uuid que no es de una unidad del proyecto: 404', async () => {
    expect((await call('22222222-2222-4222-8222-222222222222')).status).toBe(404);
  });

  it('arma el PDF (con la versión en el link) y lo deja guardar en la red', async () => {
    const res = await download(UNIT_ID, '?ref=inmo-sur');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe('inline; filename="ficha-torre-sol-n01-07.pdf"');
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400, s-maxage=31536000, immutable');
    expect(await bodyStart(res)).toBe('%PDF');
    expect(projectCanonical).toHaveBeenCalledWith('torre-sol', '/edificio/b1/unidad/N01-07');
    expect(readFinancingPlans).toHaveBeenCalledWith(expect.anything(), 'p1');
    expect(loadPdfImage).toHaveBeenCalledWith('https://abc.supabase.co/a.webp', fetch, expect.stringMatching(/^https?:\/\//));
    expect(loadPdfImage).toHaveBeenCalledWith('https://abc.supabase.co/p.svg', fetch, expect.stringMatching(/^https?:\/\//));
  });

  it('codifica el código de la unidad en la URL del QR', async () => {
    const odd = { ...unit, id: 'PB 1/A' };
    vi.mocked(getSiteProject).mockResolvedValue({ project: { ...project, units: [odd] }, isDraftPreview: false, canPublish: false });
    await download(UNIT_ID);
    expect(projectCanonical).toHaveBeenCalledWith('torre-sol', `/edificio/b1/unidad/${encodeURIComponent('PB 1/A')}`);
  });

  it('con una imagen real (JPEG) y 6 planes de nombre largo sale igual', async () => {
    const sharp = (await import('sharp')).default;
    const jpg = await sharp({ create: { width: 800, height: 500, channels: 3, background: '#88a' } }).jpeg().toBuffer();
    vi.mocked(loadPdfImage).mockResolvedValue(jpg);
    vi.mocked(readFinancingPlans).mockResolvedValue(
      Array.from({ length: 6 }, (_, i) => ({ ...newPlan(), id: `p${i}`, name: `${'Plan largo '.repeat(5)}${i}`.slice(0, 60), note: 'Cuotas en pesos al tipo de cambio del día.' })),
    );
    const res = await download(UNIT_ID);
    expect(res.status).toBe(200);
    expect(await bodyStart(res)).toBe('%PDF');
  });

  it('borrador: sale con la franja de vista previa, sin versión y sin guardarse', async () => {
    vi.mocked(getSiteProject).mockResolvedValue({ project, isDraftPreview: true, canPublish: false });
    const res = await call(UNIT_ID);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('pide el proyecto en castellano (la ruta no recibe el idioma de la página)', async () => {
    await call(UNIT_ID);
    expect(getSiteProject).toHaveBeenCalledWith('torre-sol', 'es');
    expect(getSiteProject).not.toHaveBeenCalledWith('torre-sol', 'en');
  });

  it('lang=en en un proyecto sin inglés da la ficha en castellano', async () => {
    const version = async (qs: string) => (await call(UNIT_ID, qs)).headers.get('location')!.match(/v=([0-9a-f]+)/)![1];
    const es = await version('');
    vi.mocked(getSiteProject).mockClear();
    vi.mocked(projectCanonical).mockClear();
    expect(await version('?lang=en')).toBe(es);
    expect(getSiteProject).not.toHaveBeenCalledWith('torre-sol', 'en');
    expect(projectCanonical).toHaveBeenCalledWith('torre-sol', '/edificio/b1/unidad/N01-07');
  });

  it('lang=en en un proyecto con inglés pide el proyecto en inglés y el QR va a /en', async () => {
    const bilingue = { ...project, locales: ['es', 'en'] } as Project;
    vi.mocked(getSiteProject).mockResolvedValue({ project: bilingue, isDraftPreview: false, canPublish: false });
    const es = (await call(UNIT_ID)).headers.get('location')!;
    const first = await call(UNIT_ID, '?ref=inmo-sur&lang=en');
    expect(first.status).toBe(307);
    const loc = first.headers.get('location')!;
    // La redirección a la versión conserva el idioma (y la versión no es la de castellano).
    expect(loc).toMatch(/\?ref=inmo-sur&lang=en&v=[0-9a-f]{16}$/);
    expect(loc.match(/v=(\w+)/)![1]).not.toBe(es.match(/v=(\w+)/)![1]);
    expect(getSiteProject).toHaveBeenCalledWith('torre-sol', 'en');
    expect(projectCanonical).toHaveBeenCalledWith('torre-sol', '/en/edificio/b1/unidad/N01-07');
    const res = await download(UNIT_ID, '?ref=inmo-sur&lang=en');
    expect(res.status).toBe(200);
    expect(await bodyStart(res)).toBe('%PDF');
  });

  it('en inglés los planes de pago salen con su traducción vigente; sin traducción, en castellano', async () => {
    const bilingue = { ...project, locales: ['es', 'en'] } as Project;
    const traducido = { ...newPlan(), id: 'pa', name: 'Plan 36 cuotas', note: 'Cuotas en pesos.' };
    const sinTraducir = { ...newPlan(), id: 'pb', name: 'Plan especial' };
    vi.mocked(readFinancingPlans).mockResolvedValue([traducido, sinTraducir]);
    vi.mocked(getSiteProject).mockImplementation(async (_slug, idioma) => ({
      project: bilingue, isDraftPreview: false, canPublish: false,
      traduccionesPlanes: idioma === 'en'
        ? [
            { locale: 'en', clave: 'plan:pa:name', fuente_hash: huella('Plan 36 cuotas'), texto: '36-installment plan' },
            // La nota cambió después de traducirla: queda en castellano entera.
            { locale: 'en', clave: 'plan:pa:note', fuente_hash: huella('Otra nota'), texto: 'Installments in pesos.' },
          ]
        : [],
    }));
    const contenido = async (qs: string) => {
      vi.mocked(buildFichaContent).mockClear();
      await call(UNIT_ID, qs);
      return vi.mocked(buildFichaContent).mock.results[0].value as ReturnType<typeof buildFichaContent>;
    };
    const en = await contenido('?lang=en');
    expect(en.plans.map(p => [p.name, p.note])).toEqual([['36-installment plan', 'Cuotas en pesos.'], ['Plan especial', null]]);
    expect(en.labels.planes).toBe('Payment plans');
    const es = await contenido('');
    expect(es.plans.map(p => p.name)).toEqual(['Plan 36 cuotas', 'Plan especial']);
  });

  it('lang inválido: castellano', async () => {
    const bilingue = { ...project, locales: ['es', 'en'] } as Project;
    vi.mocked(getSiteProject).mockResolvedValue({ project: bilingue, isDraftPreview: false, canPublish: false });
    await call(UNIT_ID, '?lang=pt');
    expect(getSiteProject).not.toHaveBeenCalledWith('torre-sol', 'en');
    expect(projectCanonical).toHaveBeenCalledWith('torre-sol', '/edificio/b1/unidad/N01-07');
  });

  it('error al armar: 500 y log', async () => {
    vi.mocked(readFinancingPlans).mockRejectedValue(new Error('boom'));
    const res = await call(UNIT_ID);
    expect(res.status).toBe(500);
    expect(errorSpy.mock.calls.some((c: unknown[]) => String(c[0]).startsWith('[ficha]'))).toBe(true);
  });
});

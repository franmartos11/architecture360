import { NextResponse } from 'next/server';
import { unitPathSegment } from '@/lib/site-unit';
import { renderToBuffer } from '@react-pdf/renderer';
import { getSiteProject } from '@/data/project-repository';
import { getProjectTypeConfig } from '@/lib/project-types';
import { projectCanonical } from '@/lib/project-canonical';
import { isUuid } from '@/lib/analytics/project-unit';
import { createClient } from '@/lib/supabase/server';
import { readFinancingPlans } from '@/lib/financing-server';
import { buildFichaContent, fichaFileName } from '@/lib/ficha/content';
import { loadPdfImage } from '@/lib/ficha/images';
import { qrPng } from '@/lib/ficha/qr';
import { fichaVersion } from '@/lib/ficha/version';
import { FichaDocument } from '@/lib/ficha/FichaDocument';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { clientIp } from '@/lib/request-ip';
import { isLocale, type Locale } from '@/lib/i18n/locales';
import { conIdioma } from '@/lib/i18n/path';
import { localizarPlanes } from '@/lib/i18n/contenido/localizar';
import { configuredSiteUrl } from '@/lib/site-url';

// GET /api/ficha/<slug>/<uuid de la unidad>?ref=&lang= — ficha PDF de una
// unidad, armada en el momento con los datos de ahora (como el CV del
// portfolio). Con lang=en y el proyecto en inglés, sale en inglés (textos,
// contenido traducido, fecha y QR a la página en inglés); si no, en castellano.
// Pública para proyectos publicados; un borrador solo para sus miembros
// (mismo loader que el sitio). El link usa el uuid y no el código: el código
// solo es único por piso y puede cambiar.
// Spec: docs/superpowers/specs/2026-11-24-ficha-pdf-unidad-design.md

export const runtime = 'nodejs';
// Bajar las fotos, achicarlas (sharp) y armar el PDF lleva unos segundos;
// con fotos pesadas puede pasar el límite por defecto de la función, y
// entonces Vercel responde con su página de error (HTML) en vez de la ficha.
export const maxDuration = 60;

// Origen de la app para las imágenes con ruta relativa (archivos de public/).
// La URL configurada antes que el Host del pedido, que podría venir armado.
function appOrigin(request: Request): string {
  const configured = configuredSiteUrl();
  try {
    if (configured) return new URL(configured).origin;
  } catch { /* URL mal configurada: se usa la del pedido */ }
  return new URL(request.url).origin;
}

const notFound = () => NextResponse.json({ error: 'Unidad no encontrada' }, { status: 404 });

export async function GET(request: Request, { params }: { params: Promise<{ slug: string; unitId: string }> }) {
  const { slug, unitId } = await params;
  if (!isUuid(unitId)) return notFound();

  const requestUrl = new URL(request.url);
  // La ruta no pasa por el proxy (no tiene el header del idioma): se pide en
  // castellano y, si el link lo pide y el proyecto tiene ese idioma, en ese.
  let view = await getSiteProject(slug, 'es');
  const lang = requestUrl.searchParams.get('lang');
  const locale: Locale = isLocale(lang) && lang !== 'es' && view?.project.locales.includes(lang) ? lang : 'es';
  if (locale !== 'es') view = await getSiteProject(slug, locale);
  const project = view?.project;
  const unit = project?.units.find(u => u.dbId === unitId);
  const building = unit && project?.buildings.find(b => b.id === unit.buildingId);
  if (!view || !project || !unit || !building) return notFound();

  try {
    const typeConfig = getProjectTypeConfig(project.projectType, project.saleMode, locale);
    // Nombre y nota de los planes en el idioma de la ficha (las traducciones
    // vienen con la vista del proyecto; un campo sin traducción vigente queda
    // en castellano entero).
    const plans = localizarPlanes(await readFinancingPlans(await createClient(), project.id), view.traduccionesPlanes ?? [], locale);
    const unitUrl = await projectCanonical(slug, `${conIdioma('', locale)}/edificio/${building.id}/unidad/${encodeURIComponent(unitPathSegment(unit, project.units))}`);
    const content = buildFichaContent({
      project, unit, buildingName: building.name, building, typeConfig, plans, unitUrl,
      ref: requestUrl.searchParams.get('ref'),
      isDraft: view.isDraftPreview,
      now: new Date(),
      locale,
    });

    // Proyecto publicado: la ficha se arma una vez por versión (ver
    // lib/ficha/version.ts) y Vercel la guarda. Un link sin la versión de
    // ahora (el del botón, uno viejo, uno inventado) se manda al de la
    // versión actual: así nunca se guarda una ficha bajo una versión que no
    // es la suya. Los borradores (solo miembros) no se guardan.
    const cacheable = !view.isDraftPreview;
    if (cacheable) {
      const version = fichaVersion(content);
      if (requestUrl.searchParams.get('v') !== version) {
        requestUrl.searchParams.set('v', version);
        return new NextResponse(null, {
          status: 307,
          // Relativo: el host del pedido puede ser el dominio propio del cliente.
          headers: { Location: `${requestUrl.pathname}${requestUrl.search}`, 'Cache-Control': 'private, no-store' },
        });
      }
    }

    // Armar una ficha cuesta CPU (sharp + react-pdf) y tráfico de Storage: el
    // límite va acá, no antes de la redirección, que es barata.
    const ip = clientIp(request);
    if (ip) {
      const limited = await rateLimitOrRespond(
        { key: `ficha:ip:${ip}`, windowSeconds: 600, max: 30 },
        'Descargaste muchas fichas seguidas. Esperá unos minutos e intentá de nuevo.'
      );
      if (limited) return limited;
    }

    const origin = appOrigin(request);
    const [hero, plan, qr, galleryBufs, extraPlanBufs] = await Promise.all([
      loadPdfImage(content.imageUrls.hero, fetch, origin),
      loadPdfImage(content.imageUrls.plan, fetch, origin),
      qrPng(content.qrUrl),
      Promise.all(content.imageUrls.gallery.map(g => loadPdfImage(g.url, fetch, origin))),
      Promise.all(content.imageUrls.extraPlans.map(p => loadPdfImage(p.url, fetch, origin))),
    ]);
    const gallery = content.imageUrls.gallery
      .map((g, i) => (galleryBufs[i] ? { data: galleryBufs[i]!, caption: g.caption } : null))
      .filter((g): g is { data: Buffer; caption: string | null } => g !== null);
    const extraPlans = content.imageUrls.extraPlans
      .map((p, i) => (extraPlanBufs[i] ? { data: extraPlanBufs[i]!, label: p.label } : null))
      .filter((p): p is { data: Buffer; label: string } => p !== null);

    const pdf = await renderToBuffer(<FichaDocument content={content} images={{ hero, plan, gallery, extraPlans }} qr={qr} />);

    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${fichaFileName(project.name, unit.name)}"`,
        // Con la versión en el link, el contenido de esta URL no cambia más:
        // la red de Vercel la guarda un año y el navegador un día.
        'Cache-Control': cacheable ? 'public, max-age=86400, s-maxage=31536000, immutable' : 'private, no-store',
      },
    });
  } catch (err) {
    console.error('[ficha] no se pudo generar la ficha', { slug, unitId }, err);
    return NextResponse.json({ error: 'No se pudo generar la ficha' }, { status: 500 });
  }
}

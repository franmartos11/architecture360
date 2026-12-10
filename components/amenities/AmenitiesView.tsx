'use client';

import { useState, useMemo, useCallback } from 'react';
import Image from 'next/image';
import { ProjectTypeProvider } from '@/lib/project-type-context';
import { shimmerDataUrl } from '@/lib/imagePlaceholder';
import type { ProjectTypeConfig } from '@/lib/project-types';
import { useContactModal } from '@/hooks/useContactModal';
import LeadCaptureModal from '@/components/ui/LeadCaptureModal';
import AmenityDetailScreen, { amenityPosition } from './AmenityDetailScreen';
import { totalCommonArea } from '@/lib/amenities';
import EyeIcon from '@/components/ui/icons/EyeIcon';
import { useLocale, useT } from '@/lib/i18n/client';
import { intlLocale } from '@/lib/i18n/locales';
import { etiquetaCatalogo } from '@/lib/i18n/catalogo';
import type { T } from '@/lib/i18n/t';
import type { Project, Amenity, Building } from '@/types';
import { HIGH_QUALITY } from '@/lib/optimized-image';

interface AmenitiesViewProps {
  project: Project;
  /** Preselecciona el filtro por torre, ej. al llegar desde la unidad de un edificio específico */
  initialBuildingFilter?: string;
  typeConfig: ProjectTypeConfig;
}

type Vista = 'mosaic' | 'list';

/** next/image: shimmer mientras carga la foto. */
const BLUR = 'blur' as const;

function zoneLabel(a: Amenity, buildings: Building[], t: T): string {
  if (!a.buildingId) return t('resto.amenities.todoElComplejo');
  return buildings.find(b => b.id === a.buildingId)?.name ?? t('resto.amenities.todoElComplejo');
}

export default function AmenitiesView(props: AmenitiesViewProps) {
  return (
    <ProjectTypeProvider projectType={props.project.projectType} saleMode={props.project.saleMode}>
      <AmenitiesViewInner {...props} />
    </ProjectTypeProvider>
  );
}

function AmenitiesViewInner({ project, initialBuildingFilter, typeConfig }: AmenitiesViewProps) {
  const t = useT();
  const { locale } = useLocale();
  const [zone, setZone] = useState<string>(
    initialBuildingFilter && project.buildings.some(b => b.id === initialBuildingFilter)
      ? initialBuildingFilter
      : 'all'
  );
  const [category, setCategory] = useState<string>('all');
  const [only360, setOnly360] = useState(false);
  const [vista, setVista] = useState<Vista>('mosaic');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [leadMessage, setLeadMessage] = useState<string | undefined>(undefined);

  const contactModal = useContactModal();
  const openLead = useCallback((message?: string) => {
    setLeadMessage(message);
    contactModal.open(undefined, { message });
  }, [contactModal]);

  const categoriesPresent = useMemo(() => {
    const list: string[] = [];
    project.amenities.forEach(a => { if (a.category && !list.includes(a.category)) list.push(a.category); });
    return list;
  }, [project.amenities]);

  const hasTours = useMemo(() => project.amenities.some(a => a.tourNodeId), [project.amenities]);
  const hasLocations = useMemo(() => project.amenities.some(a => a.location), [project.amenities]);
  const commonArea = useMemo(() => totalCommonArea(project.amenities), [project.amenities]);

  const matchesZone = useCallback((a: Amenity) => {
    if (zone === 'all') return true;
    if (zone === 'complex') return !a.buildingId;
    return a.buildingId === zone || !a.buildingId;
  }, [zone]);

  const filtered = useMemo(() => project.amenities.filter(a =>
    matchesZone(a) &&
    (category === 'all' || a.category === category) &&
    (!only360 || !!a.tourNodeId)
  ), [project.amenities, matchesZone, category, only360]);

  const zoneCount = useCallback((z: string) => project.amenities.filter(a => {
    if (z === 'all') return true;
    if (z === 'complex') return !a.buildingId;
    return a.buildingId === z || !a.buildingId;
  }).length, [project.amenities]);

  const clearAll = () => { setZone('all'); setCategory('all'); setOnly360(false); };
  const closeDetail = useCallback(() => setActiveId(null), []);

  const featured = project.amenities[0];
  const featuredSpecs = featured
    ? [...(featured.location ? [{ key: t('resto.amenities.ubicacion'), value: featured.location }] : []), ...(featured.specs ?? [])].slice(0, 3)
    : [];
  const cur = activeId ? project.amenities.find(a => a.id === activeId) ?? null : null;
  // Se navega dentro de lo filtrado; si la abierta quedó fuera del filtro
  // (ej. el destacado), por todas.
  const navList = cur && filtered.some(a => a.id === cur.id) ? filtered : project.amenities;
  const curIndex = cur ? navList.findIndex(a => a.id === cur.id) : -1;
  const prevAmenity = curIndex >= 0 ? navList[(curIndex - 1 + navList.length) % navList.length] : null;
  const nextAmenity = curIndex >= 0 ? navList[(curIndex + 1) % navList.length] : null;

  const enMosaico = vista === 'mosaic';

  if (project.amenities.length === 0) {
    return (
      <div className="min-h-[calc(100dvh-4rem)] bg-trevo-dark">
        <div className="text-center py-20 text-white/40 font-light">{t('resto.amenities.vacio')}</div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-trevo-dark">

      {/* ── Hero ──────────────────────────────────────────────── */}
      <div className="max-w-[1240px] mx-auto px-[16px] sm:px-[28px] pt-[26px]">

        <div className="flex items-end justify-between gap-[34px] flex-wrap mt-[26px]">
          <div className="min-w-[280px] flex-1">
            <div className="font-semibold text-[11px] tracking-[.2em] text-trevo-lightgreen">{t('resto.amenities.eyebrow')}</div>
            <div className="font-extralight text-[clamp(32px,4.6vw,48px)] leading-[1.08] text-white mt-[10px]">
              {t('resto.amenities.tituloA')} <span className="font-medium">{t('resto.amenities.tituloB')}</span>
            </div>
            <div className="font-light text-[13.5px] leading-[1.65] text-white/60 mt-[12px] max-w-[480px] text-pretty">
              {t('resto.amenities.intro', { count: project.amenities.length })}{' '}
              {t(hasTours
                ? (hasLocations ? 'resto.amenities.introTourPiso' : 'resto.amenities.introTourTorre')
                : (hasLocations ? 'resto.amenities.introPiso' : 'resto.amenities.introTorre'))}
            </div>
          </div>
          <div className="flex gap-[26px] flex-wrap">
            <Stat value={project.amenities.length} label={t('resto.amenities.statEspacios')} />
            {hasTours && <Stat value={project.amenities.filter(a => a.tourNodeId).length} label={t('resto.amenities.statCon360')} />}
            {commonArea !== null
              ? <Stat value={commonArea.toLocaleString(intlLocale(locale))} label={t('resto.amenities.statM2')} />
              : categoriesPresent.length > 0 && <Stat value={categoriesPresent.length} label={t('resto.amenities.statCategorias')} />}
          </div>
        </div>
      </div>

      {/* ── Destacado ─────────────────────────────────────────── */}
      {featured && (
        <div className="max-w-[1240px] mx-auto px-[16px] sm:px-[28px] mt-[26px]">
          <button
            onClick={() => setActiveId(featured.id)}
            className="relative w-full text-left rounded-[20px] overflow-hidden cursor-pointer bg-[#26302b] min-h-[340px] flex items-end"
          >
            {featured.images[0] && (
              <Image
                src={featured.images[0]}
                alt={featured.name}
                fill
                /* el contenedor tope es max-w-[1240px] menos el padding, no el viewport */
                sizes="(min-width: 1240px) 1184px, 100vw" quality={HIGH_QUALITY}
                placeholder={BLUR}
                blurDataURL={shimmerDataUrl(1240, 340)}
                className="object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-[#0f1210]/90 via-[#0f1210]/[.55] to-[#0f1210]/[.15]" />
            <div className="relative p-[30px_32px] max-w-[560px] flex flex-col gap-[11px]">
              <div className="flex items-center gap-[9px] flex-wrap">
                <div className="h-[24px] px-[10px] flex items-center bg-white rounded-full text-[10px] font-semibold tracking-[.12em] text-trevo-dark">{t('resto.amenities.destacado')}</div>
                <div className="h-[24px] px-[10px] flex items-center bg-white/[.14] rounded-full text-[10.5px] font-medium text-white">{zoneLabel(featured, project.buildings, t)}</div>
              </div>
              <div className="font-light text-[32px] leading-[1.15] text-white">{featured.name}</div>
              {featured.description && (
                <div className="font-light text-[13px] leading-[1.65] text-white/[.72] max-w-[430px]">{featured.description}</div>
              )}
              {featuredSpecs.length > 0 && (
                <div className="flex gap-[16px] flex-wrap mt-[2px]">
                  {featuredSpecs.map(s => (
                    <div key={s.key}>
                      <div className="font-medium text-[9.5px] tracking-[.14em] uppercase text-white/45">{s.key}</div>
                      <div className="font-normal text-[12.5px] text-white mt-[3px]">{s.value}</div>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-[9px] flex-wrap mt-[8px]">
                {featured.tourNodeId && (
                  <div className="h-[40px] px-[18px] flex items-center gap-[8px] bg-white rounded-full text-[12.5px] font-semibold text-trevo-dark">
                    <EyeIcon className="w-[15px] h-[15px]" strokeWidth={1.8} />
                    {t('resto.recorrer360')}
                  </div>
                )}
                {featured.images.length > 0 && (
                  <div className="h-[40px] px-[18px] flex items-center border border-white/[.28] rounded-full text-[12.5px] font-medium text-white">
                    {t('resto.amenities.verFotos', { count: featured.images.length })}
                  </div>
                )}
              </div>
            </div>
          </button>
        </div>
      )}

      {/* ── Filtros (sticky) ─────────────────────────────────── */}
      <div className="sticky top-16 z-20 bg-trevo-dark/90 backdrop-blur-md border-b border-white/[.08] mt-[26px]">
        <div className="max-w-[1240px] mx-auto px-[16px] sm:px-[28px] py-[12px] flex items-center gap-[14px] flex-wrap">
          {project.buildings.length > 0 && (
            <div className="flex gap-[8px] flex-wrap">
              <DarkChip active={zone === 'all'} onClick={() => setZone('all')}>{t('resto.amenities.todas')} · {zoneCount('all')}</DarkChip>
              <DarkChip active={zone === 'complex'} onClick={() => setZone('complex')}>{t('resto.amenities.todoElComplejo')} · {zoneCount('complex')}</DarkChip>
              {project.buildings.map(b => (
                <DarkChip key={b.id} active={zone === b.id} onClick={() => setZone(b.id)}>{b.name} · {zoneCount(b.id)}</DarkChip>
              ))}
            </div>
          )}
          {project.buildings.length > 0 && categoriesPresent.length > 0 && (
            <div className="w-px h-[22px] bg-white/[.14]" />
          )}
          {categoriesPresent.length > 0 && (
            <div className="flex gap-[8px] flex-wrap">
              <DarkChip active={category === 'all'} onClick={() => setCategory('all')}>{t('resto.amenities.todo')}</DarkChip>
              {categoriesPresent.map(c => (
                <DarkChip key={c} active={category === c} onClick={() => setCategory(category === c ? 'all' : c)}>{etiquetaCatalogo(c, locale)}</DarkChip>
              ))}
            </div>
          )}
          <div className="flex-1 min-w-[10px]" />
          {hasTours && (
            <button
              onClick={() => setOnly360(v => !v)}
              className={
                'h-[32px] px-[14px] flex items-center gap-[7px] rounded-full whitespace-nowrap text-[11.5px] transition-colors ' +
                (only360 ? 'font-semibold bg-white text-trevo-dark' : 'font-medium bg-white/[.08] text-white/70')
              }
            >
              <EyeIcon className="w-[13px] h-[13px]" strokeWidth={1.8} />
              {t('resto.amenities.conRecorrido360')}
            </button>
          )}
          <div className="flex border border-white/[.18] rounded-full overflow-hidden">
            <button
              onClick={() => setVista('mosaic')}
              className={'h-[30px] px-[13px] flex items-center text-[11.5px] font-medium ' + (vista === 'mosaic' ? 'bg-white text-trevo-dark' : 'text-white/60')}
            >
              {t('resto.amenities.mosaico')}
            </button>
            <button
              onClick={() => setVista('list')}
              className={'h-[30px] px-[13px] flex items-center text-[11.5px] font-medium ' + (vista === 'list' ? 'bg-white text-trevo-dark' : 'text-white/60')}
            >
              {t('resto.amenities.lista')}
            </button>
          </div>
        </div>
      </div>

      {/* ── Contenido ────────────────────────────────────────── */}
      <div className="max-w-[1240px] mx-auto px-[16px] sm:px-[28px] pt-[24px] pb-[80px]">
        <div className="font-normal text-[12px] text-white/50 mb-[16px]">
          {filtered.length === project.amenities.length
            ? t('resto.amenities.total', { count: project.amenities.length })
            : t('resto.amenities.filtrados', { n: filtered.length, total: project.amenities.length })}
        </div>

        {filtered.length === 0 ? (
          <div className="border border-white/[.12] rounded-[18px] p-[52px_26px] text-center">
            <div className="font-light text-[20px] text-white">{t('resto.amenities.sinResultados')}</div>
            <div className="font-light text-[12.5px] leading-[1.6] text-white/[.55] mt-[8px] max-w-[380px] mx-auto">
              {t('resto.amenities.sinResultadosAyuda')}
            </div>
            <button onClick={clearAll} className="h-[40px] px-[20px] inline-flex items-center bg-white rounded-full text-[12.5px] font-semibold text-trevo-dark cursor-pointer mt-[20px]">
              {t('resto.amenities.verTodos')}
            </button>
          </div>
        ) : enMosaico ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(268px,1fr))] gap-[18px]">
            {filtered.map(a => (
              <AmenityCard
                key={a.id}
                amenity={a}
                place={zoneLabel(a, project.buildings, t)}
                onClick={() => setActiveId(a.id)}
              />
            ))}

            <div className="border border-dashed border-white/20 rounded-[18px] p-[22px] flex flex-col justify-center gap-[11px] bg-trevo-lightgreen/[.08]">
              <div className="font-semibold text-[10.5px] tracking-[.16em] text-trevo-lightgreen">{t('resto.amenities.visitaGuiada')}</div>
              <div className="font-light text-[19px] leading-[1.3] text-white text-pretty">{t('resto.amenities.conocelos')}</div>
              <div className="font-light text-[12px] leading-[1.6] text-white/[.58]">{t('resto.amenities.coordinamos')}</div>
              <button
                onClick={() => openLead(t('resto.amenities.msgRecorrida'))}
                className="h-[38px] px-[18px] self-start flex items-center bg-white rounded-full text-[12px] font-semibold text-trevo-dark cursor-pointer mt-[4px]"
              >
                {t('resto.agendarVisita')}
              </button>
            </div>
          </div>
        ) : (
          <div className="border border-white/[.1] rounded-[18px] overflow-hidden">
            {filtered.map(a => (
              <AmenityRow
                key={a.id}
                amenity={a}
                place={zoneLabel(a, project.buildings, t)}
                hasLocations={hasLocations}
                onClick={() => setActiveId(a.id)}
              />
            ))}
          </div>
        )}
      </div>

      <AmenityDetailScreen
        amenity={cur}
        building={project.buildings.find(b => b.id === cur?.buildingId)}
        position={curIndex >= 0 ? amenityPosition(curIndex, navList.length) : ''}
        prev={prevAmenity && prevAmenity.id !== cur?.id ? prevAmenity : null}
        next={nextAmenity && nextAmenity.id !== cur?.id ? nextAmenity : null}
        onSelect={setActiveId}
        onClose={closeDetail}
        onRequestVisit={name => openLead(t('resto.amenities.msgVisita', { nombre: name }))}
      />

      {typeConfig.showLeads && (
        <LeadCaptureModal
          isOpen={contactModal.isOpen}
          onClose={contactModal.close}
          unit={null}
          projectSlug={project.slug}
          defaultMethod={contactModal.method}
          initialMessage={leadMessage}
        />
      )}
    </div>
  );
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="min-w-[74px]">
      <div className="font-extralight text-[28px] leading-none text-white">{value}</div>
      <div className="font-medium text-[10px] tracking-[.16em] text-white/45 mt-[7px]">{label}</div>
    </div>
  );
}

function DarkChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={
        'h-[32px] px-[14px] flex items-center rounded-full whitespace-nowrap text-[11.5px] transition-colors ' +
        (active ? 'font-semibold bg-white text-trevo-dark' : 'font-medium bg-white/[.08] text-white/70')
      }
    >
      {children}
    </button>
  );
}

function AmenityCard({ amenity, place, onClick }: { amenity: Amenity; place: string; onClick: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const metaLine = amenity.specs?.slice(0, 2).map(s => s.value).join(' · ');
  const cta = t(amenity.tourNodeId ? 'resto.amenities.ctaRecorrer' : amenity.tour3dUrl ? 'resto.amenities.ctaRecorrido3d' : 'resto.amenities.ctaDetalle');
  return (
    <button
      onClick={onClick}
      className="text-left bg-white/[.04] border border-white/[.1] rounded-[18px] overflow-hidden flex flex-col cursor-pointer transition-all duration-300 hover:border-white/30 hover:-translate-y-[3px]"
    >
      <div className="relative w-full aspect-[4/3] bg-white/[.05] overflow-hidden">
        {amenity.images[0] ? (
          <Image
            src={amenity.images[0]}
            alt={amenity.name}
            fill
            sizes="(min-width: 1024px) 300px, (min-width: 640px) 50vw, 100vw"
            placeholder={BLUR}
            blurDataURL={shimmerDataUrl()}
            className="object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-[8px]" style={{ background: 'repeating-linear-gradient(120deg, rgba(255,255,255,.035) 0 10px, rgba(255,255,255,.06) 10px 20px)' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="1.5" strokeLinecap="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 15l4.5-4 4 3.5 3-2.5L21 16" /></svg>
            <div className="font-normal text-[10.5px] text-white/45">{t('resto.renderEnCamino')}</div>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/[.78] via-black/0 to-black/10" />
        <div className="absolute top-[11px] left-[11px] right-[11px] flex items-center justify-between gap-[8px]">
          {amenity.category ? (
            <div className="h-[24px] px-[9px] flex items-center bg-black/50 backdrop-blur rounded-full text-[10px] font-medium tracking-[.08em] text-white/90">{etiquetaCatalogo(amenity.category, locale)}</div>
          ) : <div />}
          {amenity.tourNodeId && (
            <div className="h-[24px] px-[9px] flex items-center gap-[5px] bg-white/[.94] rounded-full text-[10px] font-semibold text-trevo-dark">
              <EyeIcon className="w-[11px] h-[11px]" strokeWidth={2} />
              360°
            </div>
          )}
        </div>
        <div className="absolute left-0 right-0 bottom-0 p-[14px_15px]">
          <div className="font-medium text-[17px] leading-[1.2] text-white">{amenity.name}</div>
          <div className="font-normal text-[11px] text-white/[.62] mt-[4px]">{place}{amenity.location && ` · ${amenity.location}`}</div>
        </div>
      </div>
      <div className="p-[13px_15px_14px] flex flex-col gap-[10px] flex-1">
        <div className="font-light text-[12px] leading-[1.6] text-white/60 flex-1">{amenity.description}</div>
        <div className="flex items-center justify-between gap-[10px] pt-[11px] border-t border-white/[.08]">
          <div className="font-normal text-[10.5px] text-white/45">{metaLine}</div>
          <div className="font-semibold text-[11.5px] text-brand-300">{cta}</div>
        </div>
      </div>
    </button>
  );
}

function AmenityRow({ amenity, place, hasLocations, onClick }: { amenity: Amenity; place: string; hasLocations: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <button
      onClick={onClick}
      className="w-full text-left flex items-center gap-[16px] p-[13px_16px] border-b border-white/[.07] last:border-b-0 cursor-pointer transition-colors hover:bg-white/[.04]"
    >
      <div className="w-[78px] h-[56px] flex-none rounded-[11px] overflow-hidden bg-white/[.06] relative">
        {amenity.images[0] && (
          <Image src={amenity.images[0]} alt="" fill sizes="78px" className="object-cover" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-[9px] flex-wrap">
          <div className="font-medium text-[14px] text-white">{amenity.name}</div>
          {amenity.tourNodeId && <div className="h-[20px] px-[8px] flex items-center bg-white/[.14] rounded-full text-[9.5px] font-semibold text-white">360°</div>}
        </div>
        <div className="font-light text-[11.5px] leading-[1.5] text-white/55 mt-[3px] overflow-hidden text-ellipsis whitespace-nowrap">{amenity.description}</div>
      </div>
      <div className="hidden sm:block font-normal text-[11.5px] text-white/50 flex-none">{place}</div>
      {hasLocations && (
        <div className="hidden md:block font-normal text-[11.5px] text-white/50 flex-none min-w-[86px] text-right">{amenity.location}</div>
      )}
      <div className="font-semibold text-[11.5px] text-brand-300 flex-none">{t('resto.verFlecha')}</div>
    </button>
  );
}

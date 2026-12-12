'use client';

import { m } from 'framer-motion';
import { useContentIn } from '@/components/ui/Loaded';
import { useState, useMemo, useEffect, useSyncExternalStore, startTransition } from 'react';
import { PageSkeleton, SkeletonCard } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/ToastProvider';
import DeleteProjectModal from '@/components/admin/DeleteProjectModal';
import PendingInvitations from '@/components/admin/PendingInvitations';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { hasRole, type ProjectRole } from '@/lib/project-roles';
import { formatRelativeTime } from '@/lib/relativeTime';
import { useNow, useStaleReload } from '@/lib/use-stale-reload';
import { getProjectHref, getProjectPreviewHref, getProjectDisplayUrl } from '@/lib/project-url';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import { slugify } from '@/lib/slug';
import { hardNavigate } from '@/lib/hard-navigate';
import { PROJECT_STRUCTURES, PROJECT_SALE_MODES, DEFAULT_PROJECT_TYPE, DEFAULT_SALE_MODE } from '@/lib/project-types';
import { pluralize } from '@/lib/units';
import { Badge, screenLeadClass } from '@/components/admin/panel-ui';
import QuotaRequestForm from '@/components/admin/QuotaRequestForm';
import { useQuieroSeguir } from '@/components/app/useQuieroSeguir';
import PrimerosPasos from '@/components/admin/PrimerosPasos';
import type { PrimerosPasos as PrimerosPasosDatos } from '@/lib/company/primeros-pasos';
import Dialog from '@/components/ui/Dialog';
import { FEATURES } from '@/lib/features';
import { newProjectBlocker, quotaReachedMessage, type CompanyRole } from '@/lib/company-roles';
import { optimizedImgProps } from '@/lib/optimized-image';
import { FILTROS_POR_DEFECTO, urlDeFiltros, type FiltroEstado, type OrdenProyectos, type ProyectosFiltros } from '@/lib/proyectos-filtros';
import type { QuotaRequest } from '@/lib/company/quota-request';
import type { ProjectType, ProjectSaleMode } from '@/types';

export interface ProjectRow {
  id: string;
  slug: string;
  name: string;
  location: string | null;
  masterplan_image: string | null;
  project_type: ProjectType;
  sale_mode: ProjectSaleMode;
  published: boolean;
  /** Dominio propio activo (www.torre.com), si tiene — ver GET /api/admin/projects. */
  customDomain?: string | null;
  /** La última edición del proyecto o de algo que cuelga de él (unidades, amenities…). */
  updated_at: string;
  pendingLeadsCount: number;
  /** Consultas con el próximo paso vencido (como el filtro "Paso vencido" de Consultas). */
  overdueLeadsCount?: number;
  /** Rol de quien mira en este proyecto. */
  role: ProjectRole;
  /** Id de la fila de project_members de quien mira; no existe en los proyectos propios. */
  membershipId?: string;
  unitsCount?: number;
  progress: { done: number; total: number };
  /** Lo que falta cargar, en el orden en que conviene hacerlo — ver GET /api/admin/projects. */
  missing?: string[];
  /** Lo mínimo que falta para poder publicarlo (la regla del botón "Publicar"); vacío: se puede. */
  publishMissing?: string[];
}

/** Datos de la empresa para el cupo — ver GET /api/admin/projects. */
export interface CompanyInfo {
  name: string;
  maxProjects: number;
  projectCount: number;
  role: CompanyRole;
  /** Modo soporte del admin global: no se crean ni duplican proyectos. */
  support?: boolean;
  /** Solo en prueba: si venció y si ya pidió seguir (pasar a cliente). Nunca ve "Pedir más proyectos". */
  trial?: { expired: boolean; pending: boolean };
}

/** Lo que se le dice a una prueba que no puede crear otro proyecto. */
const TRIAL_EXPIRED_TEXT = 'Tu prueba venció. Tu sitio no está en línea, pero todo lo que cargaste sigue guardado.';
const trialQuotaText = (max: number) => `Tu prueba incluye ${max} ${max === 1 ? 'proyecto' : 'proyectos'}. Para sumar más, pasá a cliente.`;

type Filter = FiltroEstado;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'published', label: 'Publicados' },
  { value: 'draft', label: 'Borradores' },
];

type Orden = OrdenProyectos;
const ORDENES: { value: Orden; label: string }[] = [
  { value: 'editados', label: 'Editados hace poco' },
  { value: 'nombre', label: 'Por nombre' },
  { value: 'falta', label: 'Les falta más' },
];

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const porcentaje = (p: ProjectRow) => (p.progress.total > 0 ? Math.round((p.progress.done / p.progress.total) * 100) : 100);
/** "Portada, Ubicación y Equipo". */
const enLista = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

// Adónde lleva cada tarjeta: con algo por cargar, a Sitio (ahí están la portada y
// las secciones vacías); con todo cargado, al tablero del proyecto.
const DESTINO_CARGA = '/admin/sitio';
const DESTINO_TABLERO = '/admin';

// La portada se ve a lo ancho de la tarjeta: una columna en el celular, dos o tres hasta
// 1280 px y cuatro de ~300 px después. Sin esto se bajaba el original subido entero.
const PORTADA_SIZES = '(max-width: 639px) 100vw, (max-width: 1279px) 50vw, 420px';

// Rayas del diseño para portadas vacías / de muestra.
const STRIPES = 'repeating-linear-gradient(135deg, #EFECE6 0 12px, #F5F3EE 12px 24px)';

export interface ProyectosInitial {
  projects: ProjectRow[]; activeProjectId: string | null; company: CompanyInfo | null;
  /** Con el cupo lleno, el pedido de más proyectos que espera respuesta (solo administradores). */
  quotaRequest?: QuotaRequest | null;
  /** La tarjeta de "Primeros pasos" de las empresas nuevas (solo administradores); null = no va. */
  primerosPasos?: PrimerosPasosDatos | null;
}

// El servidor entrega la lista ya armada (initial); acá solo se vuelve a pedir después
// de duplicar (sin tapar la lista) o al volver con atrás/adelante a una página vieja
// (renderedAt: cuándo la armó el servidor). Borrar, salir y publicar se aplican ahí mismo.
export default function ProyectosView({ initial, initialError = null, renderedAt, initialFiltros = FILTROS_POR_DEFECTO }: {
  initial: ProyectosInitial | null; initialError?: string | null; renderedAt?: number;
  /** Búsqueda, filtro y orden que traía la dirección. */
  initialFiltros?: ProyectosFiltros;
}) {
  const contentIn = useContentIn();
  const [projects, setProjects] = useState<ProjectRow[] | null>(initial?.projects ?? null);
  const [company, setCompany] = useState<CompanyInfo | null>(initial?.company ?? null);
  const [quotaRequest, setQuotaRequest] = useState<QuotaRequest | null>(initial?.quotaRequest ?? null);
  // "Quiero seguir" de una prueba (sin cupo o vencida): pide pasar a cliente.
  const seguir = useQuieroSeguir(!!company?.trial?.pending);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState(initialFiltros.q);
  const [filter, setFilter] = useState<Filter>(initialFiltros.estado);
  const [orden, setOrden] = useState<Orden>(initialFiltros.orden);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  // La dirección acompaña a la búsqueda, el filtro y el orden (sin navegar): volver con
  // atrás desde un proyecto deja la lista como estaba.
  useEffect(() => {
    const next = urlDeFiltros({ q: query, estado: filter, orden });
    if (next !== window.location.search) {
      window.history.replaceState(null, '', `${window.location.pathname}${next}`);
    }
  }, [query, filter, orden]);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(initialError ?? '');
  // Ventana de Nuevo proyecto (o, sin cupo, la de pedir más).
  const [nuevoOpen, setNuevoOpen] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(initial?.activeProjectId ?? null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectRow | null>(null);
  const toast = useToast();
  const confirmDialog = useConfirm();

  // El menú ⋯ se cierra tocando afuera o con Escape (y el foco vuelve a su botón).
  useEffect(() => {
    if (!menuOpenId) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.(`[data-project-menu="${menuOpenId}"]`)) setMenuOpenId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpenId(null);
      document.getElementById(`menu-btn-${menuOpenId}`)?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menuOpenId]);

  // quiet: sin el esqueleto (la recarga de una página vieja deja ver la lista mientras llega).
  const fetchProjects = (quiet: boolean) => {
    if (!quiet) startTransition(() => setLoading(true));
    fetch('/api/admin/projects')
      .then(res => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((data: ProyectosInitial) => {
        setProjects(data.projects);
        setCompany(data.company);
        setQuotaRequest(data.quotaRequest ?? null);
        setActiveProjectId(data.activeProjectId);
        setLoadError('');
        setLoading(false);
      })
      .catch((err) => {
        if (err?.message === '401') { window.location.href = '/admin/login'; return; }
        console.error(err);
        setLoadError('No se pudieron cargar tus proyectos.');
        setLoading(false);
      });
  };

  const load = () => fetchProjects(false);
  // Sacar una tarjeta sin volver a pedir la lista (borrar o salir de un proyecto).
  const quitar = (id: string, cuentaEnCupo: boolean) => {
    setProjects(ps => ps?.filter(x => x.id !== id) ?? ps);
    if (cuentaEnCupo) setCompany(c => (c ? { ...c, projectCount: Math.max(0, c.projectCount - 1) } : c));
    setActiveProjectId(a => (a === id ? null : a));
  };
  useStaleReload(renderedAt, () => fetchProjects(true));
  // "Editado hace…" con la hora del servidor en el primer render: la hidratación coincide.
  const now = useNow(renderedAt);

  // false también si se cayó la red (no tira: nadie queda esperando).
  const setActiveProject = async (id: string) => {
    try {
      const res = await fetch('/api/admin/active-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: id }),
      });
      return res.ok;
    } catch {
      return false;
    }
  };

  const enterProject = async (id: string, destino: string) => {
    setMenuOpenId(null);
    setSelectingId(id);
    if (await setActiveProject(id)) {
      hardNavigate(destino); // fuerza reload para que las rutas API lean la cookie nueva
      return;
    }
    setSelectingId(null);
    toast('No se pudo entrar a ese proyecto.', 'error');
  };

  const cupoLibre = company ? Math.max(0, company.maxProjects - company.projectCount) : 0;

  const handleDuplicate = async (p: ProjectRow) => {
    setMenuOpenId(null);
    const ok = await confirmDialog({
      title: `Duplicar «${p.name}»`,
      message: `Se crea «${p.name} (copia)» como borrador, con todo lo cargado menos las consultas y los comentarios. `
        + 'Las imágenes son las mismas del original: si borrás una en un proyecto, se va de los dos. '
        + `Usa 1 proyecto de tu cupo (${cupoLibre === 1 ? 'te queda 1' : `te quedan ${cupoLibre}`}).`,
      confirmLabel: 'Duplicar',
    });
    if (!ok) return;
    setDuplicatingId(p.id);
    try {
      const res = await fetch(`/api/admin/projects/${p.id}/duplicate`, { method: 'POST' });
      if (res.ok) {
        toast(`Listo: «${p.name} (copia)» quedó como borrador.`);
        fetchProjects(true); // la copia trae sus conteos: se pide la lista, sin taparla
      } else {
        const data = await res.json().catch(() => ({}));
        toast(data.error ?? 'No se pudo duplicar el proyecto.', 'error');
      }
    } catch {
      toast('No se pudo duplicar el proyecto. Revisá la conexión y probá de nuevo.', 'error');
    } finally {
      setDuplicatingId(null);
    }
  };

  // Un borrador que ya tiene lo mínimo se publica desde su tarjeta (el servidor vuelve a
  // revisar lo mínimo y que quien publica sea administrador).
  const handlePublish = async (p: ProjectRow) => {
    setMenuOpenId(null);
    const ok = await confirmDialog({
      title: `Publicar «${p.name}»`,
      message: 'El link del proyecto pasa a funcionar para todos. Podés volver a borrador cuando quieras.',
      confirmLabel: 'Publicar',
    });
    if (!ok) return;
    setPublishingId(p.id);
    try {
      const res = await fetch(`/api/admin/project?projectId=${encodeURIComponent(p.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ published: true }),
      });
      if (res.ok) {
        setProjects(ps => ps?.map(x => (x.id === p.id ? { ...x, published: true } : x)) ?? ps);
        toast(`«${p.name}» quedó publicado.`);
      } else {
        const data = await res.json().catch(() => ({}));
        toast(data.error ?? 'No se pudo publicar el proyecto.', 'error');
      }
    } catch {
      toast('No se pudo publicar el proyecto. Revisá la conexión y probá de nuevo.', 'error');
    } finally {
      setPublishingId(null);
    }
  };

  const handleLeave = async (p: ProjectRow) => {
    setMenuOpenId(null);
    if (!p.membershipId) return;
    const ok = await confirmDialog({
      message: `Vas a dejar de tener acceso a «${p.name}». Para volver, alguien con permiso te tiene que invitar de nuevo.`,
      confirmLabel: 'Salir del proyecto',
      danger: true,
    });
    if (!ok) return;
    setLeavingId(p.id);
    try {
      const res = await fetch(`/api/members/${p.membershipId}`, { method: 'DELETE' });
      if (res.ok) {
        toast('Saliste del proyecto.');
        quitar(p.id, false);
      } else {
        const data = await res.json().catch(() => ({}));
        toast(data.error ?? 'No se pudo salir del proyecto.', 'error');
      }
    } catch {
      toast('No se pudo salir del proyecto.', 'error');
    } finally {
      setLeavingId(null);
    }
  };

  const q = sinAcentos(query.trim());
  const buscados = useMemo(() => (projects ?? []).filter(p => !q || sinAcentos(`${p.name} ${p.location ?? ''}`).includes(q)), [projects, q]);
  const cuantos: Record<Filter, number> = {
    all: buscados.length,
    published: buscados.filter(p => p.published).length,
    draft: buscados.filter(p => !p.published).length,
  };
  const visible = useMemo(() => buscados
    .filter(p => (filter === 'draft' ? !p.published : filter === 'published' ? p.published : true))
    .sort((a, b) => orden === 'nombre'
      ? a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
      : orden === 'falta'
        ? porcentaje(a) - porcentaje(b) || a.name.localeCompare(b.name, 'es')
        : String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? ''))),
  [buscados, filter, orden]);

  if (loading) return (
    <div className="carga-guiada min-h-[calc(100vh-64px)] bg-[#F5F3EE]">
      <main className="max-w-[1320px] mx-auto px-4 py-8 sm:px-10 sm:py-10">
        <PageSkeleton eyebrow={false} actions={1}>
          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))' }}>
            {Array.from({ length: 6 }, (_, i) => <SkeletonCard key={i} lines={2} />)}
          </div>
        </PageSkeleton>
      </main>
    </div>
  );

  const total = projects?.length ?? 0;
  const publishedCount = (projects ?? []).filter(p => p.published).length;
  // Quién puede crear: null = sí; 'quota' = sin cupo (el botón pasa a pedir más); 'role'/'support' = no;
  // 'trial_expired'/'trial_quota' = prueba vencida o sin cupo (la ventana ofrece "Quiero seguir").
  const blocker = newProjectBlocker(company);
  const trialBlocker = blocker === 'trial_expired' || blocker === 'trial_quota';
  const sinCupo = blocker === 'quota' || trialBlocker;
  const cupoTexto = !company ? null
    : blocker === 'support' ? 'Modo soporte: acá no se crean ni duplican proyectos'
    : blocker === 'trial_expired' ? 'Tu prueba venció'
    : blocker === 'quota' || blocker === 'trial_quota' ? 'Sin cupo para proyectos nuevos'
    : blocker === 'role' ? 'Los proyectos nuevos los crea un administrador'
    : cupoLibre === 1 ? 'Te queda 1' : `Te quedan ${cupoLibre}`;
  // Sin proyectos, el botón está en el centro ("Crear el primer proyecto"): arriba no se repite.
  // Una prueba sin proyectos ve el aviso en el centro (ver abajo).
  const botonNuevo = blocker === 'quota' || ((trialBlocker || blocker === null) && total > 0);

  return (
    <m.div {...contentIn} className="carga-guiada min-h-[calc(100vh-64px)] bg-[#F5F3EE]">
      <main className="max-w-[1320px] mx-auto px-4 py-8 sm:px-10 sm:py-10 flex flex-col gap-6">
        <PrimerosPasos datos={initial?.primerosPasos} />
        <div className="flex items-start justify-between gap-x-6 gap-y-4 flex-wrap">
          <div className="min-w-0">
            <h1 className="sr-only">Mis proyectos</h1>
            <p className={screenLeadClass}>
              {total > 0 ? `${total} proyecto${total === 1 ? '' : 's'} · ${publishedCount} publicado${publishedCount === 1 ? '' : 's'}` : 'Todavía no hay proyectos en tu empresa.'}
            </p>
            {/* El cupo es de quien lo puede usar o pedir: administradores (y soporte, que ve por qué no puede). */}
            {company && (company.role === 'administrador' || company.support) && (
              <div className="mt-2 flex items-center gap-2.5 flex-wrap text-[13px]">
                <span className="text-gray-700"><span className="font-semibold text-gray-900">{company.projectCount} de {company.maxProjects}</span> proyectos</span>
                <span aria-hidden="true" className="w-24 h-1.5 rounded-full bg-[#EAE7E0] overflow-hidden">
                  <span className={`block h-full rounded-full ${sinCupo ? 'bg-amber-600' : 'bg-[#37463F]'}`} style={{ width: `${Math.min(100, (company.projectCount / Math.max(1, company.maxProjects)) * 100)}%` }} />
                </span>
                <span className={sinCupo ? 'text-amber-800 font-medium' : 'text-gray-600'}>{cupoTexto}</span>
              </div>
            )}
          </div>
          {botonNuevo && (
            <button type="button" onClick={() => setNuevoOpen(true)}
              className={`min-h-[44px] px-4 rounded-[10px] text-sm font-semibold inline-flex items-center gap-2 max-sm:w-full justify-center ${sinCupo ? 'border border-gray-300 bg-white text-gray-900 hover:border-gray-400' : 'bg-gray-900 text-white hover:bg-gray-800'}`}>
              {blocker === 'quota' ? (quotaRequest ? 'Pedido enviado' : 'Pedir más proyectos')
                : trialBlocker ? (seguir.asked ? 'Pedido enviado' : 'Nuevo proyecto')
                : (<><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>Nuevo proyecto</>)}
            </button>
          )}
        </div>

        {total > 0 && (
          <div className="flex items-center gap-2.5 flex-wrap">
            <label className="flex-1 sm:flex-none sm:w-[264px] flex items-center gap-2.5 min-h-[44px] px-3.5 rounded-[10px] border border-gray-200 bg-white focus-within:border-brand-700">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6B6A65" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar en mis proyectos" aria-label="Buscar en mis proyectos"
                className="flex-1 min-w-0 bg-transparent text-sm text-gray-900 outline-none placeholder:text-gray-500" />
            </label>
            <div role="radiogroup" aria-label="Filtrar" className="inline-flex p-[3px] rounded-[10px] bg-[#EAE7E0]">
              {FILTERS.map(f => (
                <button key={f.value} type="button" role="radio" aria-checked={filter === f.value} onClick={() => setFilter(f.value)}
                  className={`min-h-[38px] px-3 rounded-lg text-[13px] ${filter === f.value ? 'bg-white font-semibold text-gray-900 shadow-[0_1px_2px_rgba(23,25,26,0.06)]' : 'text-gray-600 hover:text-gray-900'}`}>
                  {f.label} <span className={filter === f.value ? 'text-gray-500' : 'text-gray-500'}>{cuantos[f.value]}</span>
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-2 text-[13px] text-gray-600">
              <span className="sr-only sm:not-sr-only">Ordenar</span>
              <select value={orden} onChange={e => setOrden(e.target.value as Orden)} aria-label="Ordenar"
                className="min-h-[44px] px-3 rounded-[10px] border border-gray-200 bg-white text-[13px] text-gray-900 outline-none focus:border-brand-700">
                {ORDENES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          </div>
        )}

        {FEATURES.perProjectMembers && <PendingInvitations onChange={load} />}

        {loadError && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-white px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
            <p className="m-0 text-sm text-red-700">{loadError}</p>
            <button type="button" onClick={load} className="min-h-[40px] px-3 rounded-[10px] border border-gray-300 text-sm font-medium text-gray-900 hover:border-gray-400">Reintentar</button>
          </div>
        )}

        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))' }}>
          {visible.map(p => {
            const isActive = p.id === activeProjectId;
            const isBusy = selectingId !== null || deleteTarget !== null || duplicatingId !== null || leavingId !== null || publishingId !== null;
            const trabajo = selectingId === p.id ? 'Abriendo…' : duplicatingId === p.id ? 'Duplicando…' : leavingId === p.id ? 'Saliendo…' : publishingId === p.id ? 'Publicando…' : null;
            const pct = porcentaje(p);
            const structure = PROJECT_STRUCTURES[p.project_type];
            const units = p.unitsCount ?? 0;
            const meta = [
              structure?.label ?? p.project_type,
              structure?.hasUnitStep && units > 0 ? `${units} ${units === 1 ? structure.unitLabel.toLowerCase() : pluralize(structure.unitLabel.toLowerCase())}` : null,
              p.location,
            ].filter(Boolean).join(' · ');
            const missing = p.missing ?? [];
            const destino = missing.length > 0 ? DESTINO_CARGA : DESTINO_TABLERO;
            const verConsultas = hasRole(p.role, 'gestor') && p.sale_mode === 'venta';
            const nuevas = verConsultas ? p.pendingLeadsCount : 0;
            const vencidas = verConsultas ? (p.overdueLeadsCount ?? 0) : 0;
            const consultasHref = `/admin/consultas?project=${encodeURIComponent(p.id)}`;
            const editado = `Editado ${formatRelativeTime(p.updated_at, 'es', now.getTime())}`;
            // Borrador: si ya tiene lo mínimo, se publica desde acá (administradores); si no, qué le falta.
            const paraPublicar = p.publishMissing ?? [];
            const listoParaPublicar = !p.published && paraPublicar.length === 0;
            const puedePublicar = listoParaPublicar && hasRole(p.role, 'administrador') && !company?.support;
            const estado = listoParaPublicar ? 'Listo para publicar' : p.published && missing.length === 0 ? 'Todo cargado' : null;
            const item = 'flex items-center w-full text-left min-h-[40px] px-2.5 rounded-lg text-[13px] text-gray-900 hover:bg-gray-100';
            return (
              <div
                key={p.id}
                aria-busy={trabajo ? true : undefined}
                className={`group relative flex flex-col rounded-2xl bg-white transition-shadow hover:shadow-[0_12px_32px_-14px_rgba(23,25,26,0.25)] border ${
                  isActive ? 'border-brand-700' : 'border-gray-200'
                } ${isBusy ? 'pointer-events-none' : ''}`}
              >
                <div className="relative aspect-[16/9] rounded-t-[15px] overflow-hidden flex items-center justify-center" style={p.masterplan_image ? undefined : { background: STRIPES }}>
                  {p.masterplan_image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img {...optimizedImgProps(p.masterplan_image, PORTADA_SIZES)} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                  ) : (
                    <span className="text-[13px] text-gray-700 bg-white px-2.5 py-1.5 rounded-lg">Sin portada</span>
                  )}
                  <div className="absolute left-3 top-3 right-14 flex flex-wrap gap-1.5">
                    <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${p.published ? 'bg-gray-900 text-white' : 'bg-white text-amber-800'}`}>
                      {p.published ? 'Publicado' : 'Borrador'}
                    </span>
                    {isActive && <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white text-brand-700">Abierto ahora</span>}
                  </div>
                  <button
                    type="button" id={`menu-btn-${p.id}`} data-project-menu={p.id}
                    aria-label={`Opciones de ${p.name}`} aria-expanded={menuOpenId === p.id} aria-haspopup="menu"
                    onClick={() => setMenuOpenId(m => (m === p.id ? null : p.id))}
                    disabled={isBusy}
                    className={`absolute z-10 top-2.5 right-2.5 w-9 h-9 rounded-lg bg-white/95 text-gray-700 flex items-center justify-center hover:text-gray-900 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100 ${menuOpenId === p.id ? 'lg:opacity-100' : ''}`}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
                  </button>
                  {trabajo && (
                    <div className="absolute inset-0 z-20 bg-white/75 flex items-center justify-center">
                      <span role="status" className="text-[13px] font-semibold text-gray-900 bg-white px-3 py-1.5 rounded-lg shadow-sm">{trabajo}</span>
                    </div>
                  )}
                </div>
                {menuOpenId === p.id && (
                  <div
                    data-project-menu={p.id} aria-label={`Opciones de ${p.name}`}
                    className="absolute top-12 right-2.5 w-[208px] bg-white border border-gray-200 rounded-xl shadow-[0_16px_34px_-14px_rgba(23,25,26,.3)] p-1.5 z-30"
                  >
                    <button type="button" onClick={() => enterProject(p.id, DESTINO_TABLERO)} className={item}>Abrir tablero</button>
                    {missing.length > 0 && <button type="button" onClick={() => enterProject(p.id, DESTINO_CARGA)} className={item}>Seguir cargando</button>}
                    {puedePublicar && <button type="button" onClick={() => handlePublish(p)} className={item}>Publicar</button>}
                    {verConsultas && <Link prefetch={false} href={consultasHref} onClick={() => setMenuOpenId(null)} className={item}>Ver consultas</Link>}
                    <a href={p.published ? getProjectHref(p.slug, p.customDomain) : getProjectPreviewHref(p.slug)} target="_blank" rel="noreferrer" onClick={() => setMenuOpenId(null)} className={item}>{p.published ? 'Ver sitio público' : 'Vista previa (borrador)'}</a>
                    {p.role === 'dueño' ? (
                      <>
                        {/* Modo soporte: ni duplicar ni borrar (ver docs/superpowers/specs/2026-12-10-modo-soporte-design.md). */}
                        {!company?.support && (
                          <>
                            {cupoLibre > 0 && blocker !== 'trial_expired' ? (
                              <button type="button" onClick={() => handleDuplicate(p)} className={item}>Duplicar</button>
                            ) : (
                              <span className="flex flex-col px-2.5 py-1.5 text-[13px] text-gray-500">Duplicar<span className="text-[11px]">{
                                blocker === 'trial_expired' ? 'Tu prueba venció.'
                                  : company?.trial ? 'Sin cupo en la prueba: pasá a cliente.'
                                  : 'Sin cupo: pedí más proyectos.'
                              }</span></span>
                            )}
                            <div className="h-px bg-gray-200 my-1 mx-1.5" />
                            <button type="button" onClick={() => { setMenuOpenId(null); setDeleteTarget(p); }} className={`${item} !text-red-700 hover:!bg-red-50`}>Eliminar proyecto</button>
                          </>
                        )}
                      </>
                    ) : FEATURES.perProjectMembers && p.membershipId ? (
                      <>
                        <div className="h-px bg-gray-200 my-1 mx-1.5" />
                        <button type="button" onClick={() => handleLeave(p)} className={`${item} !text-red-700 hover:!bg-red-50`}>Salir del proyecto</button>
                      </>
                    ) : null}
                  </div>
                )}

                <div className="p-[18px] flex flex-col gap-3 flex-1">
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      {/* El nombre es el botón de la tarjeta: su ::after la cubre entera, así se puede tocar en cualquier lado
                          sin anidar botones (el ⋯ y las consultas quedan por encima). */}
                      <button
                        type="button" disabled={isBusy} onClick={() => enterProject(p.id, destino)}
                        className="block max-w-full text-left m-0 font-display text-[19px] leading-snug font-semibold tracking-[-0.02em] text-gray-900 line-clamp-2 break-words outline-none after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-brand-700 cursor-pointer"
                      >
                        {p.name}
                        <span className="sr-only">
                          {`, ${p.published ? 'publicado' : 'borrador'}, ${p.progress.done} de ${p.progress.total} listas. ${missing.length > 0 ? 'Seguir cargando' : 'Abrir'}`}
                        </span>
                      </button>
                      <p className="m-0 mt-0.5 text-xs text-gray-600 truncate" title={meta || undefined}>{meta || 'Sin ubicación cargada'}</p>
                      <p className="m-0 mt-0.5 text-xs text-gray-500 truncate">{editado}</p>
                    </div>
                    {p.progress.total > 0 && <ProgressRing pct={pct} label={`${p.progress.done} de ${p.progress.total} listas (portada y secciones)`} />}
                  </div>
                  {/* Las consultas que esperan algo, en el cuerpo (sobre la portada tapaban la foto). Llevan a Consultas
                      con el mismo filtro con que se cuentan: el número coincide al entrar. Quedan por encima del botón-tarjeta. */}
                  {(nuevas > 0 || vencidas > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 -mt-1">
                      {nuevas > 0 && (
                        // Sin precarga: una por tarjeta, cada una pasa por el proxy (sesión + acceso) aunque nadie la toque.
                        <Link prefetch={false} href={`${consultasHref}&status=nuevo`} className="relative z-10 inline-flex rounded-md hover:ring-1 hover:ring-amber-300">
                          <Badge tone="new">{nuevas} consulta{nuevas === 1 ? '' : 's'} nueva{nuevas === 1 ? '' : 's'}</Badge>
                        </Link>
                      )}
                      {vencidas > 0 && (
                        <Link
                          prefetch={false} href={`${consultasHref}&paso=vencido`}
                          aria-label={`${vencidas} consulta${vencidas === 1 ? '' : 's'} con el próximo paso vencido en ${p.name}`}
                          className="relative z-10 inline-flex rounded-md hover:ring-1 hover:ring-red-300"
                        >
                          <Badge tone="danger">{vencidas} con paso vencido</Badge>
                        </Link>
                      )}
                    </div>
                  )}
                  {missing.length > 0 && (
                    <p className="m-0 text-xs text-gray-700 line-clamp-2" title={`Falta: ${enLista(missing)}`}>
                      <span className="font-semibold text-gray-900">Falta:</span> {enLista(missing)}
                    </p>
                  )}
                  {!p.published && paraPublicar.length > 0 && (
                    <p className="m-0 -mt-1.5 text-xs text-amber-800 line-clamp-2" title={`Para publicar: ${enLista(paraPublicar)}`}>
                      <span className="font-semibold">Para publicar:</span> {enLista(paraPublicar)}
                    </p>
                  )}
                  {/* El progreso ya lo dicen el anillo y "Falta": el pie dice si se puede publicar y adónde lleva. */}
                  <div className="mt-auto pt-3 border-t border-gray-200 flex items-center justify-between gap-3">
                    <span
                      className={`min-w-0 text-xs ${listoParaPublicar ? 'text-brand-700 font-medium' : 'text-gray-600'}`}
                      title={estado ?? undefined}
                    >
                      {estado}
                    </span>
                    {puedePublicar ? (
                      <button
                        type="button" onClick={() => handlePublish(p)} disabled={isBusy}
                        className="relative z-10 shrink-0 min-h-[36px] px-3 rounded-lg bg-gray-900 text-white text-[13px] font-semibold hover:bg-gray-800"
                      >
                        Publicar
                      </button>
                    ) : (
                      <span aria-hidden="true" className="shrink-0 text-[13px] font-semibold text-gray-900">{missing.length > 0 ? 'Seguir cargando' : 'Abrir'} →</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {total === 0 && !loadError && (
          <div className="px-6 py-12 bg-white border border-gray-200 rounded-2xl flex flex-col items-center gap-3 text-center">
            <p className="m-0 font-display text-[22px] font-semibold text-gray-900">{blocker === 'role' ? 'Tu empresa todavía no tiene proyectos' : 'Empezá por tu primer proyecto'}</p>
            {blocker !== 'role' && !trialBlocker && <p className="m-0 max-w-[420px] text-sm text-gray-600">Elegís qué forma tiene y le ponés nombre. La carga guiada te lleva paso a paso por lo demás.</p>}
            {trialBlocker && company && (
              <TrialSeguir
                text={blocker === 'trial_expired' ? TRIAL_EXPIRED_TEXT : trialQuotaText(company.maxProjects)}
                seguir={seguir}
              />
            )}
            {blocker === null && (
              <button type="button" onClick={() => setNuevoOpen(true)} className="mt-2 min-h-[44px] px-5 rounded-[10px] bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800">Crear el primer proyecto</button>
            )}
            {blocker === 'role' && <p className="m-0 mt-1 text-sm font-medium text-gray-900">Los proyectos nuevos los crea un administrador de tu empresa.</p>}
          </div>
        )}

        {visible.length === 0 && total > 0 && (
          <div className="p-10 bg-white border border-gray-200 rounded-2xl flex flex-col items-center gap-2">
            <p className="m-0 text-sm font-semibold text-gray-900">Ningún proyecto coincide con esa búsqueda</p>
            <button type="button" onClick={() => { setQuery(''); setFilter('all'); }} className="min-h-[40px] text-sm font-semibold text-brand-700 underline underline-offset-2">
              Ver todos mis proyectos
            </button>
          </div>
        )}
      </main>

      {nuevoOpen && blocker === 'quota' && company && (
        <Dialog open onClose={() => setNuevoOpen(false)} title="Sin cupo para proyectos nuevos" description={quotaReachedMessage(company.maxProjects)} size="md" variant="sheet">
          <QuotaRequestForm maxProjects={company.maxProjects} initialRequest={quotaRequest} onChange={setQuotaRequest} />
        </Dialog>
      )}
      {nuevoOpen && trialBlocker && company && (
        <Dialog open onClose={() => setNuevoOpen(false)} title="Nuevo proyecto" size="md" variant="sheet"
          description={blocker === 'trial_expired' ? TRIAL_EXPIRED_TEXT : trialQuotaText(company.maxProjects)}>
          <TrialSeguir seguir={seguir} align="start" />
        </Dialog>
      )}
      {nuevoOpen && blocker === null && (
        <NewProjectDialog
          onClose={() => setNuevoOpen(false)}
          onCreated={async (id) => {
            if (!(await setActiveProject(id))) { toast('No se pudo activar el proyecto nuevo.', 'error'); return false; }
            hardNavigate('/admin/carga'); // fuerza reload para que las rutas API lean la cookie nueva
            return true;
          }}
        />
      )}

      <DeleteProjectModal
        project={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => { if (deleteTarget) quitar(deleteTarget.id, true); setDeleteTarget(null); }}
      />
    </m.div>
  );
}

/** Anillo de progreso de la tarjeta (diseño: 34px, trazo #37463F sobre #EAE7E0, % en el centro). */
function ProgressRing({ pct, label }: { pct: number; label: string }) {
  const C = 2 * Math.PI * 15;
  return (
    <span className="relative w-[38px] h-[38px] shrink-0" title={label} aria-hidden="true">
      <svg width="38" height="38" viewBox="0 0 38 38" className="-rotate-90">
        <circle cx="19" cy="19" r="15" fill="none" stroke="#EAE7E0" strokeWidth="3" />
        <circle cx="19" cy="19" r="15" fill="none" stroke="#37463F" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(C * pct) / 100} ${C}`} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-gray-900">
        {pct >= 100
          ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17.5 19 7" /></svg>
          : `${pct}%`}
      </span>
    </span>
  );
}

// Íconos de cada forma (trazo, sin emoji) — mismos dibujos que el diseño de la carga.
const FORM_ICONS: Record<ProjectType, string> = {
  edificio: 'M5 21V3h14v18M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M3 21h18',
  duplex: 'M3 21V10l5-4 5 4v11M13 21V10l4-4 4 4v11M2 21h20',
  casa: 'M4 21V10l8-6 8 6v11M10 21v-6h4v6',
  loteo: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',
  unico: 'M12 3 3 8l9 5 9-5zM3 8v8l9 5 9-5V8',
};

/** Orden del diseño: de lo más común a lo más particular. */
const FORM_ORDER: ProjectType[] = ['edificio', 'duplex', 'casa', 'loteo', 'unico'];

const FORM_HINTS: Record<ProjectType, string> = {
  edificio: 'Pisos y unidades',
  duplex: 'Varias casas',
  casa: 'Una unidad',
  loteo: 'Lotes en plano',
  unico: 'Obra o concurso',
};

// "Vas a cargar:" — qué pasos trae la carga guiada de cada combinación.
function willLoad(type: ProjectType, saleMode: ProjectSaleMode): string {
  const byType: Record<ProjectType, string[]> = {
    edificio: ['Torres, pisos y unidades', 'Tipologías', 'Planta tipo'],
    duplex: ['Dúplex y sus unidades', 'Modelo de unidad', 'Plano del conjunto'],
    casa: ['Datos de la casa', 'Ambientes y recorrido 360°'],
    loteo: saleMode === 'venta' ? ['Plano del loteo', 'Manzanas y lotes', 'Precios por m²'] : ['Plano del loteo', 'Manzanas y lotes'],
    unico: ['Niveles y plantas', 'Espacios'],
  };
  const tail = saleMode === 'venta' ? ['Precios, estados y consultas'] : ['Ficha para tu portfolio'];
  return [...byType[type], ...tail].join(' · ');
}

// Origen del panel (para mostrar el link del proyecto); en el servidor no hay, y la
// hidratación usa ese valor vacío antes de pasar al real.
const sinSuscripcion = () => () => {};
const useOrigin = () => useSyncExternalStore(sinSuscripcion, () => window.location.origin, () => '');

function NewProjectDialog({ onCreated, onClose }: {
  /** Activa el proyecto y navega; false si no se pudo (la ventana queda abierta). */
  onCreated: (id: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const origin = useOrigin();
  const [form, setForm] = useState({
    name: '',
    projectType: DEFAULT_PROJECT_TYPE as ProjectType,
    saleMode: DEFAULT_SALE_MODE as ProjectSaleMode,
  });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const ready = form.name.trim().length > 1;
  const structure = PROJECT_STRUCTURES[form.projectType];

  const handleCreate = async () => {
    if (!ready || creating) return;
    setError('');
    setCreating(true);
    try {
      const res = await fetch('/api/admin/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        const created = await res.json();
        if (await onCreated(created.id)) return; // navega: queda en "Creando…"
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? 'No se pudo crear el proyecto.');
      }
    } catch {
      setError('No se pudo crear el proyecto. Revisá la conexión y probá de nuevo.');
    }
    setCreating(false);
  };

  return (
    <Dialog
      open onClose={onClose} dismissible={!creating} size="lg" variant="sheet"
      title="Nuevo proyecto" description="Dos decisiones y el nombre. Todo lo demás se edita después."
      footer={(
        <>
          <button type="button" onClick={onClose} disabled={creating} className="min-h-[44px] px-4 rounded-[10px] border border-gray-300 bg-white text-sm font-medium text-gray-900 hover:border-gray-400 disabled:opacity-50">Cancelar</button>
          <button
            type="button" onClick={handleCreate} disabled={!ready || creating}
            className="min-h-[44px] px-5 rounded-[10px] text-sm font-semibold text-white bg-gray-900 hover:bg-gray-800 disabled:bg-gray-200 disabled:text-gray-500 transition-colors"
          >
            {creating ? 'Creando…' : ready ? 'Crear y empezar' : 'Poné un nombre para empezar'}
          </button>
        </>
      )}
    >
      <div className="flex flex-col gap-6">
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2.5">
          <legend className="mb-2.5 text-xs font-semibold text-gray-900">1 · ¿Qué forma tiene el desarrollo?</legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {FORM_ORDER.map(key => [key, PROJECT_STRUCTURES[key]] as const).map(([key, config]) => {
              const on = form.projectType === key;
              return (
                <button
                  type="button" key={key} aria-pressed={on}
                  onClick={() => setForm(f => ({
                    ...f, projectType: key,
                    saleMode: config.allowedSaleModes.includes(f.saleMode) ? f.saleMode : config.allowedSaleModes[0],
                  }))}
                  title={config.description}
                  className={`text-left flex flex-col gap-1 min-h-[84px] p-3 rounded-xl transition-colors ${on ? 'border-[1.5px] border-brand-700 bg-brand-50' : 'border border-gray-200 bg-white hover:border-gray-300'}`}
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={on ? 'text-brand-700' : 'text-gray-500'}>
                    <path d={FORM_ICONS[key]} />
                  </svg>
                  <span className="text-[13px] font-semibold text-gray-900 mt-1">{config.label}</span>
                  <span className="text-[11px] text-gray-500">{FORM_HINTS[key]}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2.5">
          <legend className="mb-2.5 text-xs font-semibold text-gray-900">2 · ¿Es para vender o solo para mostrar?</legend>
          <div className="grid grid-cols-2 gap-2">
            {(Object.entries(PROJECT_SALE_MODES) as [ProjectSaleMode, typeof PROJECT_SALE_MODES[ProjectSaleMode]][]).map(([key, config]) => {
              const allowed = structure.allowedSaleModes.includes(key);
              const on = form.saleMode === key;
              return (
                <button
                  type="button" key={key} aria-pressed={on} disabled={!allowed}
                  onClick={() => setForm(f => ({ ...f, saleMode: key }))}
                  title={allowed ? config.description : `Un ${structure.label.toLowerCase()} no se vende por unidades.`}
                  className={`text-left flex flex-col gap-1 min-h-[64px] p-3 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${on ? 'border-[1.5px] border-brand-700 bg-brand-50' : 'border border-gray-200 bg-white hover:border-gray-300'}`}
                >
                  <span className="text-[13px] font-semibold text-gray-900">{config.label}</span>
                  <span className="text-[11px] text-gray-500">{key === 'venta' ? 'Precios, estados y consultas' : 'Portfolio, sin precios'}</span>
                </button>
              );
            })}
          </div>
          {!structure.allowedSaleModes.includes('venta') && (
            <p className="m-0 text-[11px] text-gray-500">Un {structure.label.toLowerCase()} no se vende por unidades: queda para mostrar.</p>
          )}
        </fieldset>

        <label className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-gray-900">3 · Nombre del proyecto</span>
          <input
            value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
            onKeyDown={e => { if (e.key === 'Enter') void handleCreate(); }}
            placeholder="Ej: Loteo Zona Sur" maxLength={150}
            className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-gray-300 text-[15px] outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-700 placeholder:text-gray-500"
          />
          <span className="text-[11px] text-gray-500">
            Tu link: <span className="font-medium text-brand-700 font-mono break-all">{getProjectDisplayUrl(slugify(form.name) || 'mi-proyecto', origin).replace(/^https?:\/\//, '')}</span>
          </span>
        </label>

        <div className="rounded-xl bg-gray-100 p-3.5 text-xs text-gray-600 leading-relaxed flex flex-col gap-1.5">
          <span className="font-semibold text-gray-900">Vas a cargar:</span>
          {willLoad(form.projectType, form.saleMode)}
        </div>

        {error && <p role="alert" className="m-0 text-[13px] text-red-700">{error}</p>}
      </div>
    </Dialog>
  );
}

/**
 * Por qué una prueba no puede crear otro proyecto y "Quiero seguir" (o, si ya
 * lo pidió, "Te escribimos en breve"). Nunca el formulario de pedir cupo: una
 * prueba no pide cupo, pasa a cliente.
 */
function TrialSeguir({ text, seguir, align = 'center' }: { text?: string; seguir: ReturnType<typeof useQuieroSeguir>; align?: 'center' | 'start' }) {
  return (
    <div className={`flex flex-col gap-3 ${align === 'center' ? 'items-center text-center' : 'items-start'}`}>
      {text && <p className="m-0 max-w-[420px] text-sm text-gray-700">{text}</p>}
      {seguir.asked ? (
        <p role="status" className="m-0 text-sm font-semibold text-gray-900">Te escribimos en breve.</p>
      ) : (
        <button type="button" onClick={() => void seguir.ask()} disabled={seguir.sending}
          className="min-h-[44px] px-5 rounded-[10px] bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800 disabled:opacity-60">
          {seguir.sending ? 'Mandando…' : 'Quiero seguir'}
        </button>
      )}
      {seguir.error && <p role="alert" className="m-0 text-sm text-red-700">{seguir.error}</p>}
    </div>
  );
}

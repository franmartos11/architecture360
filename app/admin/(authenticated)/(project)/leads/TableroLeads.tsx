'use client';

import { Fragment, useState, useEffect, useMemo, useRef, startTransition, createContext, useContext } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  type DragStartEvent,
  type DragEndEvent,
} from '@dnd-kit/core';
import { ArrowRight, CalendarDays, Check, ChevronRight, Mail, MessageCircle, Phone, Search, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui/ToastProvider';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { notifyLeadsChanged } from '@/lib/leads-events';
import { useLeadArrivals, useTitleCount } from '@/lib/use-lead-arrivals';
import LoadingSpinner from '@/components/ui/LoadingSpinner';
import ErrorState from '@/components/ui/ErrorState';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import { useActiveProjectId, withActiveProject } from '@/lib/active-project-context';
import { useProjectRole } from '@/lib/project-role-context';
import { hasRole } from '@/lib/project-roles';
import type { Lead } from '@/types';
import type { WaVisita } from '@/types/whatsapp-bot';
import { textoTurno } from '@/lib/whatsapp-bot/visitas';
import { filasCalificacion } from '@/lib/whatsapp-bot/calificacion';
import { leadChannelLabel, NO_CHANNEL, type Channel } from '@/lib/analytics/channels';
import { Card, btnSecondary } from '@/components/admin/panel-ui';
import { Avatar, ChipFiltro, Cifra, Contador, Etiqueta, MarcaIdioma, PillInteres, hace, linkWhatsappLead } from './leads-ui';
import { SOURCE_LABELS } from '@/lib/lead-sources';
import { LEAD_STAGE_LABEL_ONE, type LeadStage } from '@/lib/company-dashboard';

// Unidades del proyecto, por código — para mostrar "6B · 2 dorm." y la
// ficha (estado, m², precio) de la unidad por la que preguntó cada lead.
// leads.unit_name guarda el código de la unidad tal como se ve en el sitio.
interface UnitInfo {
  id: string;
  code: string;
  floor_id: string;
  building_id: string | null;
  model_name: string | null;
  type: string | null;
  bedrooms: number | null;
  total_area: number | null;
  inner_area: number | null;
  price: number | null;
  currency: string | null;
  status: 'available' | 'reserved' | 'sold';
}
const UnitsContext = createContext<Map<string, UnitInfo>>(new Map());
// Inmobiliarias y campañas del proyecto: para mostrar el canal de cada lead por su nombre.
const CanalesContext = createContext<Channel[]>([]);
const useCanalDe = (lead: Lead) => leadChannelLabel(lead.ref, useContext(CanalesContext));

function useLeadUnit(unitName: string | null | undefined): UnitInfo | undefined {
  const units = useContext(UnitsContext);
  if (!unitName) return undefined;
  const key = unitName.trim();
  return units.get(key) ?? units.get(key.replace(/^unidad\s+/i, ''));
}

function unitTypology(u: UnitInfo): string | null {
  if (u.bedrooms && u.bedrooms > 0) return `${u.bedrooms} dorm.`;
  return u.model_name || u.type || null;
}

const STATUS_PILL: Record<UnitInfo['status'], { label: string; cls: string }> = {
  available: { label: 'Disponible', cls: 'bg-brand-100 text-brand-800' },
  reserved: { label: 'Reservada', cls: 'bg-amber-100 text-amber-800' },
  sold: { label: 'Vendida', cls: 'bg-gray-900 text-white' },
};

const COLUMNS = [
  { id: 'nuevo', label: 'Nuevos', dot: '#37463F', next: 'Marcar como contactado' },
  { id: 'contactado', label: 'Contactados', dot: '#9DB3A5', next: 'Pasar a negociación' },
  { id: 'negociacion', label: 'En negociación', dot: '#E3B567', next: 'Marcar venta cerrada' },
  { id: 'cerrado', label: 'Venta cerrada', dot: '#17191A', next: '' },
] as const;


type Filtro = 'todos' | 'sin' | 'calientes' | '7d' | 'descartados';
const FILTROS: { id: Filtro; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'sin', label: 'Sin contactar' },
  { id: 'calientes', label: 'Calientes' },
  { id: '7d', label: 'Últimos 7 días' },
  // Solo aparece si hay alguna: muestra únicamente las descartadas, para recuperarlas.
  { id: 'descartados', label: 'Descartados' },
];

const METHOD_LABEL: Record<string, string> = { whatsapp: 'WhatsApp', email: 'Email', phone: 'Llamada', telefono: 'Llamada', form: 'Formulario', formulario: 'Formulario', chat: 'Chat' };
// Orígenes conocidos con su nombre legible (el resto se muestra capitalizado).
// Acá el bot se distingue del WhatsApp que el comprador escribió a mano (method 'whatsapp').
const SOURCE_LABEL: Record<string, string> = { ...SOURCE_LABELS, whatsapp_bot: 'Bot de WhatsApp' };

/** Origen en una sola etiqueta corta: "WhatsApp · Bot", "Formulario · Sitio". */
function origenCorto(lead: Lead): string | null {
  if (lead.source?.toLowerCase() === 'whatsapp_bot') return 'WhatsApp · Bot';
  if (lead.source?.toLowerCase() === 'chat_web') return 'Sitio · Chat';
  const t = leadTags(lead);
  return t.length ? t.join(' · ') : null;
}

/** "ayer" o "hace 3 h": para frases. */
const haceFrase = (iso: string) => (hace(iso) === 'ayer' ? 'ayer' : `hace ${hace(iso)}`);

const estadoDe = (l: Lead) => l.status || 'nuevo';

function leadTags(lead: Lead): string[] {
  const tags: string[] = [];
  if (lead.method) tags.push(METHOD_LABEL[lead.method.toLowerCase()] ?? lead.method);
  if (lead.source) {
    const s = SOURCE_LABEL[lead.source.toLowerCase()] ?? lead.source.charAt(0).toUpperCase() + lead.source.slice(1).replace(/_/g, ' ');
    if (!tags.includes(s)) tags.push(s);
  }
  return tags;
}

/** Próxima visita (no cancelada) de cada lead, por lead o por su chat de WhatsApp. */
type ProximaVisita = { visita: WaVisita; texto: string; porConfirmar: boolean };
const ProximasContext = createContext<(lead: Lead) => ProximaVisita | null>(() => null);
// Cuántas otras consultas tiene la misma persona (mismo teléfono o mail), por id; lo cuenta el servidor.
const RepetidosContext = createContext<Record<string, number>>({});

/** "3 consultas": la persona escribió más de una vez. Solo se marca, no se juntan. */
function MarcaRepite({ lead }: { lead: Lead }) {
  const otras = useContext(RepetidosContext)[lead.id] ?? 0;
  if (otras === 0) return null;
  return (
    <Etiqueta className="!bg-amber-50 !text-amber-900">
      <span title={`Esta persona hizo ${otras + 1} consultas (mismo teléfono o mail)`}>{otras + 1} consultas</span>
    </Etiqueta>
  );
}

function textoVisita(v: WaVisita): string {
  const [dia, fecha, hora] = textoTurno(new Date(v.inicio)).split(' ');
  return `${dia} ${fecha} · ${hora}`;
}

/** Cuerpo de la tarjeta: nombre, unidad y etiquetas. Es la parte que se arrastra. */
function LeadCardBody({ lead }: { lead: Lead }) {
  const origen = origenCorto(lead);
  const canal = useCanalDe(lead);
  const unit = useLeadUnit(lead.unit_name);
  const typology = unit ? unitTypology(unit) : null;
  const repite = (useContext(RepetidosContext)[lead.id] ?? 0) > 0;
  return (
    <>
      <span className="flex justify-between items-baseline gap-2">
        <span className="text-[15px] font-semibold text-gray-900 truncate">{lead.name ?? 'Sin nombre'}</span>
        <span className="text-xs text-gray-500 shrink-0 whitespace-nowrap">{hace(lead.created_at)}</span>
      </span>
      <span className="text-sm text-gray-700 truncate">{lead.unit_name ? `${unit?.code ?? lead.unit_name}${typology ? ` · ${typology}` : ''}` : 'Consulta general'}</span>
      {(origen || canal || lead.calificacion || repite || lead.locale === 'en') && (
        <span className="flex gap-1.5 flex-wrap">
          {lead.calificacion && <PillInteres t={lead.calificacion.temperatura} />}
          <MarcaRepite lead={lead} />
          <MarcaIdioma locale={lead.locale} />
          {canal && <Etiqueta>{canal}</Etiqueta>}
          {origen && <Etiqueta>{origen}</Etiqueta>}
        </span>
      )}
    </>
  );
}

/**
 * Pie de la tarjeta (debajo de la línea punteada): la próxima visita y "Ver chat".
 * Va FUERA de la parte arrastrable: esa es un role="button" de dnd-kit y un
 * botón no puede vivir dentro de otro. `replica` es la versión inerte del DragOverlay.
 */
function LeadCardPie({ lead, onVerChat, replica }: { lead: Lead; onVerChat?: (id: string) => void; replica?: boolean }) {
  const proxima = useContext(ProximasContext)(lead);
  const conv = lead.wa_conversacion_id;
  if (!proxima && !conv) return null;
  return (
    <div className="mx-3.5 py-2.5 border-t border-dashed border-gray-200 flex items-center gap-2 text-[13px] text-gray-700">
      <CalendarDays className="w-4 h-4 shrink-0 text-gray-500" aria-hidden="true" />
      <span className="flex-1 min-w-0 truncate">
        {proxima
          ? <span title={proxima.porConfirmar ? 'Visita por confirmar' : 'Visita confirmada'}><span className="sr-only">Visita </span><span className="inline-block first-letter:uppercase">{proxima.texto}</span>{proxima.porConfirmar && <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-amber-500 align-middle" aria-hidden="true" />}</span>
          : <span className="text-gray-500">Sin visita</span>}
      </span>
      {conv && (replica
        ? <span aria-hidden="true" className="text-xs font-semibold text-brand-700">Ver chat</span>
        : (
          <button type="button" onClick={() => onVerChat?.(conv)} className="min-h-[28px] px-1 text-xs font-semibold text-brand-700 underline-offset-2 hover:underline" title="Ver la conversación de WhatsApp">
            Ver chat
          </button>
        ))}
    </div>
  );
}

const CARD_CLASS = 'bg-white rounded-xl flex flex-col transition-shadow';

function DraggableLeadCard({ lead, selected, onSelect, onVerChat, fija = false }: { lead: Lead; selected: boolean; onSelect: () => void; onVerChat: (conversacionId: string) => void; fija?: boolean }) {
  // `fija`: no se arrastra (las descartadas no cambian de etapa hasta recuperarlas).
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: lead.id, disabled: fija });
  // dnd-kit mide el bloque entero (para que el DragOverlay tenga el mismo alto),
  // pero se arrastra y se abre solo desde el cuerpo.
  return (
    <div
      ref={setNodeRef}
      className={`${CARD_CLASS} ${selected ? 'border-[1.5px] border-gray-900 shadow-[0_0_0_3px_rgba(55,70,63,0.14)]' : 'border border-gray-200 shadow-[0_1px_2px_rgba(23,25,26,0.04)] hover:shadow-[0_4px_14px_rgba(23,25,26,.10)]'}`}
      style={{ opacity: isDragging ? 0.35 : 1 }}
    >
      <div
        {...attributes}
        {...listeners}
        onClick={onSelect}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
        aria-pressed={selected}
        aria-label={`${lead.name ?? 'Sin nombre'}${lead.unit_name ? `, ${lead.unit_name}` : ''}`}
        className="px-3.5 pt-3.5 pb-3 flex flex-col gap-2 text-left rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
        style={{ cursor: fija ? 'pointer' : 'grab', touchAction: fija ? undefined : 'none' }}
      >
        <LeadCardBody lead={lead} />
      </div>
      <LeadCardPie lead={lead} onVerChat={onVerChat} />
    </div>
  );
}

function DroppableColumn({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className="flex-1 flex flex-col gap-2.5 rounded-xl min-h-[80px]"
      style={{
        background: isOver ? 'rgba(23,25,26,.05)' : undefined,
        outline: isOver ? '2px dashed rgba(23,25,26,.18)' : '2px solid transparent',
        outlineOffset: -2,
        transition: 'background .15s, outline-color .15s',
      }}
    >
      {children}
    </div>
  );
}

/** Celular: tarjeta de un lead sin contactar, con sus atajos (Ver chat, Llamar, Contactado). */
function TarjetaMovil({ lead, onAbrir, onVerChat, onContactado }: { lead: Lead; onAbrir: () => void; onVerChat: (id: string) => void; onContactado: () => void }) {
  const proxima = useContext(ProximasContext)(lead);
  const unit = useLeadUnit(lead.unit_name);
  const tags = leadTags(lead);
  const btn = 'min-h-[44px] rounded-[10px] border border-gray-300 bg-white text-sm font-medium text-gray-900 flex items-center justify-center gap-1.5';
  return (
    <article className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <button type="button" onClick={onAbrir} className="w-full text-left flex items-center gap-3 p-3.5">
        <Avatar nombre={lead.name} size={44} />
        <span className="flex-1 min-w-0 flex flex-col gap-0.5">
          <span className="text-base font-semibold text-gray-900 truncate">{lead.name ?? 'Sin nombre'}</span>
          <span className="text-[13px] text-gray-600 truncate">
            {[unit?.code ?? lead.unit_name ?? 'Consulta general', haceFrase(lead.created_at), tags[0]].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1 shrink-0">
          {lead.calificacion && <PillInteres t={lead.calificacion.temperatura} />}
          <MarcaRepite lead={lead} />
          <MarcaIdioma locale={lead.locale} />
        </span>
      </button>
      {proxima && (
        <div className="mx-3.5 mb-3 flex items-center gap-2 rounded-[10px] bg-gray-100 px-3 py-2 text-[13px] text-gray-900">
          <CalendarDays className="w-4 h-4 shrink-0 text-gray-600" aria-hidden="true" />
          <span className="flex-1 min-w-0 truncate">Visita <b className="font-semibold">{proxima.texto}</b></span>
          {proxima.porConfirmar && <span className="text-xs font-semibold text-amber-800">Por confirmar</span>}
        </div>
      )}
      <div className="grid grid-cols-[1fr_44px_1fr] gap-2 px-3.5 pb-3.5">
        {lead.wa_conversacion_id
          ? <button type="button" onClick={() => onVerChat(lead.wa_conversacion_id!)} className={btn}><MessageCircle className="w-4 h-4" aria-hidden="true" />Ver chat</button>
          : <span />}
        {lead.phone
          ? <a href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`} aria-label={`Llamar a ${lead.name ?? 'este lead'}`} className={btn}><Phone className="w-4 h-4" aria-hidden="true" /></a>
          : <span />}
        <button type="button" onClick={onContactado} className={`${btn} border-gray-900`}><Check className="w-4 h-4" aria-hidden="true" />Contactado</button>
      </div>
    </article>
  );
}

// Lo que devuelve /api/admin/leads/tablero (lib/leads-tablero.ts).
type Estado = (typeof COLUMNS)[number]['id'];
interface Columna { leads: Lead[]; nextCursor: string | null; total: number }
interface Tablero {
  columns: Record<Estado, Columna>;
  chips: Record<Filtro, number>;
  stats: { total: number; sinContactar: number; masVieja: string | null; calientes: number; conChat: number };
  refs: string[];
  repetidos?: Record<string, number>;
  /** Hora del servidor al armarlo. */
  at?: string;
}

// Ordenadas de la más nueva a la más vieja, como las trae la API.
const porFecha = (a: Lead, b: Lead) => (a.created_at === b.created_at ? b.id.localeCompare(a.id) : b.created_at.localeCompare(a.created_at));

export default function TableroLeads() {
  const activeProjectId = useActiveProjectId();
  // Leads es de gestor para arriba (la API responde 401 por debajo). La guarda
  // vive acá, en el cliente, y no en un layout que lea la cookie: el rol sale
  // del contexto de ESTA pestaña, que coincide con su proyecto.
  const router = useRouter();
  const searchParams = useSearchParams();
  const canSeeLeads = hasRole(useProjectRole(), 'gestor');
  const toast = useToast();
  const confirm = useConfirm();
  // El tablero viene armado del servidor: 50 por columna (más con "Cargar más"),
  // y los números contados en la base. Antes se bajaba la lista entera.
  const [tablero, setTablero] = useState<Tablero | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [cargandoMas, setCargandoMas] = useState<Estado | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const verDescartados = filtro === 'descartados';
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('lead'));
  // El del link ?lead= cuando no está entre los cargados (más viejo, o descartado).
  const [suelto, setSuelto] = useState<Lead | null>(null);
  const [query, setQuery] = useState('');
  const [q, setQ] = useState(''); // el buscador, con la espera de 300 ms
  const [unitsByCode, setUnitsByCode] = useState<Map<string, UnitInfo>>(() => new Map());
  const [visitas, setVisitas] = useState<WaVisita[]>([]);
  const [canales, setCanales] = useState<Channel[]>([]);
  // null = todos los canales; NO_CHANNEL = sin canal; si no, el ref.
  const [canal, setCanal] = useState<string | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());
  // Las que llegaron después de armar el tablero: aviso para traerlas (no se recarga solo).
  const nuevas = useLeadArrivals(tablero?.at ? withActiveProject(`/api/admin/leads?count=1&since=${Date.parse(tablero.at)}`, activeProjectId) : null);
  useTitleCount(nuevas);

  // Las unidades y las visitas son un extra (tipología, próxima visita): si
  // fallan, los leads se ven igual.
  useEffect(() => {
    if (!canSeeLeads) return;
    fetch(withActiveProject('/api/admin/units', activeProjectId))
      .then(res => (res.ok ? res.json() : []))
      .then((list: UnitInfo[]) => {
        if (Array.isArray(list)) setUnitsByCode(new Map(list.map(u => [u.code, u])));
      })
      .catch(() => {});
    fetch(withActiveProject('/api/admin/channels', activeProjectId))
      .then(res => (res.ok ? res.json() : []))
      .then((list: Channel[]) => { if (Array.isArray(list)) setCanales(list); })
      .catch(() => {});
    fetch(withActiveProject('/api/admin/whatsapp-bot/visitas', activeProjectId))
      .then(res => (res.ok ? res.json() : null))
      .then((d: { visitas?: WaVisita[] } | null) => {
        if (Array.isArray(d?.visitas)) {
          setVisitas(d.visitas);
          setAhora(Date.now());
        }
      })
      .catch(() => {});
  }, [activeProjectId, canSeeLeads]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Lo que se le pide a la API para los filtros de ahora.
  const filtros = useMemo(() => {
    const p = new URLSearchParams();
    if (filtro !== 'todos') p.set('filtro', filtro);
    if (q) p.set('q', q);
    if (canal) p.set('canal', canal);
    return p.toString();
  }, [filtro, q, canal]);
  const urlTablero = (extra = '') => withActiveProject(`/api/admin/leads/tablero${filtros || extra ? `?${[filtros, extra].filter(Boolean).join('&')}` : ''}`, activeProjectId);
  const filtrosRef = useRef(filtros);
  useEffect(() => { filtrosRef.current = filtros; }, [filtros]);

  useEffect(() => {
    if (!canSeeLeads) {
      router.replace('/admin');
      return;
    }
    let vivo = true;
    startTransition(() => {
      setLoading(true);
      setError(false);
    });
    fetch(urlTablero())
      .then(res => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((data: Tablero) => { if (vivo) setTablero(data); })
      .catch(err => {
        console.error(err);
        if (vivo) setError(true);
      })
      .finally(() => { if (vivo) setLoading(false); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProjectId, canSeeLeads, filtros, reload]);

  const cargarMas = async (estado: Estado) => {
    const cursor = tablero?.columns[estado].nextCursor;
    if (!cursor || cargandoMas) return;
    const pedidos = filtros;
    setCargandoMas(estado);
    try {
      const res = await fetch(urlTablero(`status=${estado}&cursor=${encodeURIComponent(cursor)}`));
      if (!res.ok) throw new Error(String(res.status));
      const page: { leads: Lead[]; nextCursor: string | null; repetidos?: Record<string, number> } = await res.json();
      if (filtrosRef.current !== pedidos) return; // cambió el filtro mientras tanto
      setTablero(t => {
        if (!t) return t;
        const col = t.columns[estado];
        const ya = new Set(col.leads.map(l => l.id));
        return {
          ...t,
          repetidos: { ...t.repetidos, ...page.repetidos },
          columns: { ...t.columns, [estado]: { ...col, nextCursor: page.nextCursor, leads: [...col.leads, ...page.leads.filter(l => !ya.has(l.id))] } },
        };
      });
    } catch (e) {
      console.error(e);
    } finally {
      setCargandoMas(null);
    }
  };

  const cargados = useMemo(() => (tablero ? COLUMNS.flatMap(c => tablero.columns[c.id].leads) : []), [tablero]);

  // ?lead= de un lead que no está cargado: se busca solo ese.
  const faltaSeleccionado = !!selectedId && !!tablero && !cargados.some(l => l.id === selectedId) && suelto?.id !== selectedId;
  useEffect(() => {
    if (!faltaSeleccionado || !selectedId) return;
    let vivo = true;
    fetch(withActiveProject(`/api/admin/leads?id=${encodeURIComponent(selectedId)}`, activeProjectId))
      .then(res => (res.ok ? res.json() : null))
      .then((d: { lead?: Lead } | null) => { if (vivo && d?.lead) setSuelto(d.lead); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [faltaSeleccionado, selectedId, activeProjectId]);

  // La ficha se cierra con Escape.
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelectedId(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId]);

  const proximaDe = useMemo(() => {
    const proximas = visitas
      .filter(v => v.estado !== 'cancelada' && new Date(v.fin).getTime() >= ahora)
      .sort((a, b) => a.inicio.localeCompare(b.inicio));
    return (lead: Lead): ProximaVisita | null => {
      const v = proximas.find(x => (x.lead_id && x.lead_id === lead.id) || (x.conversacion_id && x.conversacion_id === lead.wa_conversacion_id));
      return v ? { visita: v, texto: textoVisita(v), porConfirmar: v.estado === 'agendada' } : null;
    };
  }, [visitas, ahora]);

  const handleWhatsApp = (lead: Lead) => {
    // Si vino del bot, se sigue la charla en Conversaciones; si no, wa.me.
    if (lead.wa_conversacion_id) return handleVerChat(lead.wa_conversacion_id);
    const href = linkWhatsappLead(lead);
    if (!href) return;
    window.open(href, '_blank');
  };

  // Mueve el lead de columna en lo cargado y corrige los números.
  const mover = (t: Tablero, lead: Lead, to: string): Tablero => {
    const from = estadoDe(lead) as Estado;
    if (from === to || !(to in t.columns)) return t;
    const moved = { ...lead, status: to };
    const columns = { ...t.columns };
    columns[from] = { ...columns[from], total: Math.max(0, columns[from].total - 1), leads: columns[from].leads.filter(l => l.id !== lead.id) };
    // Con "Sin contactar" elegido, el que sale de Nuevos ya no se ve.
    if (filtro !== 'sin') {
      const dest = columns[to as Estado];
      columns[to as Estado] = { ...dest, total: dest.total + 1, leads: [...dest.leads.filter(l => l.id !== lead.id), moved].sort(porFecha) };
    }
    const delta = (to === 'nuevo' ? 1 : 0) - (from === 'nuevo' ? 1 : 0);
    return {
      ...t,
      columns,
      chips: { ...t.chips, sin: Math.max(0, t.chips.sin + delta) },
      stats: { ...t.stats, sinContactar: Math.max(0, t.stats.sinContactar + delta) },
    };
  };

  const updateLeadStatus = async (id: string, status: string) => {
    const lead = cargados.find(l => l.id === id) ?? (suelto?.id === id ? suelto : null);
    if (!lead) return;
    const antes = tablero;
    setTablero(t => (t && cargados.some(l => l.id === id) ? mover(t, lead, status) : t));
    if (suelto?.id === id) setSuelto({ ...suelto, status });
    try {
      const res = await fetch(`/api/admin/leads/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch (error) {
      console.error(error);
      // Vuelve como estaba.
      setTablero(antes);
      if (suelto?.id === id) setSuelto(suelto);
    }
  };

  // Descartar o recuperar desde la ficha. La ficha sigue abierta con lo que
  // devuelve la API (queda como "suelto") y el tablero se vuelve a pedir.
  const [descartando, setDescartando] = useState(false);
  const toggleDescarte = async (lead: Lead) => {
    const descartada = !!lead.discarded_at;
    if (!descartada && !(await confirm({ title: 'Descartar consulta', message: 'Sale del tablero y de los conteos. Podés recuperarla desde el chip Descartados.', confirmLabel: 'Descartar', cancelLabel: 'Cancelar', danger: true }))) return;
    setDescartando(true);
    try {
      const res = await fetch(`/api/admin/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ discarded: !descartada }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const guardado = (await res.json()) as Lead;
      const marcar = (l: Lead) => (l.id === lead.id ? { ...l, discarded_at: guardado.discarded_at ?? null } : l);
      // Marcado ya en lo cargado (la ficha lo muestra al instante); el tablero
      // que se vuelve a pedir lo saca de la vista.
      setTablero(t => t && { ...t, columns: Object.fromEntries(COLUMNS.map(c => [c.id, { ...t.columns[c.id], leads: t.columns[c.id].leads.map(marcar) }])) as Tablero['columns'] });
      setSuelto(marcar(lead));
      setReload(n => n + 1);
      notifyLeadsChanged();
      toast(descartada ? 'Consulta recuperada.' : 'Consulta descartada.');
    } catch (error) {
      console.error(error);
      toast(descartada ? 'No se pudo recuperar la consulta.' : 'No se pudo descartar la consulta.', 'error');
    } finally {
      setDescartando(false);
    }
  };

  // "Ver chat": pasa a la pestaña Conversaciones con ese chat abierto.
  function handleVerChat(conversacionId: string) {
    const next = new URLSearchParams(searchParams.toString());
    next.set('tab', 'conversaciones');
    next.set('c', conversacionId);
    next.delete('lead');
    router.replace(`?${next.toString()}`, { scroll: false });
  }

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    if (!over || verDescartados) return;
    const lead = cargados.find(l => l.id === active.id);
    if (!lead) return;
    const newStatus = String(over.id);
    if (estadoDe(lead) !== newStatus) {
      updateLeadStatus(lead.id, newStatus);
    }
  };

  if (!canSeeLeads) return null;
  if (!tablero) return loading
    ? <LoadingSpinner text="Cargando leads..." tone="light" />
    : <ErrorState message="No se pudieron cargar los leads." onRetry={() => setReload(r => r + 1)} />;

  const { stats, chips } = tablero;
  // Opciones del filtro: canales registrados + refs que llegaron sin registrar.
  const refsSueltos = tablero.refs.filter(r => !canales.some(c => c.slug === r));
  const hayCanales = canales.length > 0 || refsSueltos.length > 0;
  const proximasVisitas = visitas.filter(v => v.estado !== 'cancelada' && new Date(v.fin).getTime() >= ahora);
  const hayResultados = COLUMNS.some(c => tablero.columns[c.id].total > 0);

  const activeLead = activeId ? cargados.find(l => l.id === activeId) : null;
  const selected = selectedId ? cargados.find(l => l.id === selectedId) ?? (suelto?.id === selectedId ? suelto : null) : null;

  const diasVisitas = [...new Set(proximasVisitas.slice().sort((a, b) => a.inicio.localeCompare(b.inicio)).map(v => textoTurno(new Date(v.inicio)).split(' ').slice(0, 2).join(' ')))];

  // "Cargar más" de una columna: cuántas faltan.
  const masDe = (estado: Estado, clase = '') => {
    const col = tablero.columns[estado];
    if (!col.nextCursor) return null;
    const faltan = Math.max(0, col.total - col.leads.length);
    return (
      <button type="button" disabled={cargandoMas !== null} onClick={() => cargarMas(estado)}
        className={`min-h-[44px] rounded-xl border border-dashed border-gray-300 text-[13px] font-semibold text-gray-700 hover:border-gray-400 disabled:opacity-60 ${clase}`}>
        {cargandoMas === estado ? 'Cargando…' : `Cargar más (${faltan.toLocaleString('es-AR')})`}
      </button>
    );
  };

  return (
    <UnitsContext.Provider value={unitsByCode}>
    <CanalesContext.Provider value={canales}>
    <ProximasContext.Provider value={proximaDe}>
    <RepetidosContext.Provider value={tablero.repetidos ?? {}}>
    <div className="flex flex-col gap-6">
      {stats.total > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Cifra label="Consultas" valor={stats.total} detalle={stats.conChat > 0 ? `${stats.conChat} por WhatsApp` : 'Del sitio'} />
          <Cifra tono="brand" label="Sin contactar" valor={stats.sinContactar} detalle={stats.masVieja && stats.sinContactar > 0 ? `La más vieja llegó ${haceFrase(stats.masVieja)}` : 'Al día'} />
          <Cifra label="Calientes" valor={stats.calientes} detalle="Según el bot" />
          <Cifra label="Visitas próximas" valor={proximasVisitas.length} detalle={diasVisitas.length ? diasVisitas.slice(0, 2).join(' y ') : 'Ninguna agendada'} />
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <label className="flex items-center gap-2.5 min-h-[44px] px-3.5 rounded-[10px] border border-gray-300 bg-white w-full sm:w-[300px] focus-within:border-brand-700">
          <Search className="w-4 h-4 shrink-0 text-gray-500" aria-hidden="true" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar por nombre, unidad o teléfono" aria-label="Buscar por nombre o unidad"
            className="flex-1 min-w-0 bg-transparent text-[15px] text-gray-900 outline-none placeholder:text-gray-500" />
        </label>
        {stats.total > 0 && (
          <div role="group" aria-label="Filtrar leads" className="flex gap-1.5 overflow-x-auto max-w-full -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none]">
            {FILTROS.filter(f => f.id !== 'descartados' || chips.descartados > 0 || verDescartados).map(f => (
              <ChipFiltro key={f.id} activo={filtro === f.id} onClick={() => setFiltro(f.id)} cantidad={chips[f.id]}>{f.label}</ChipFiltro>
            ))}
          </div>
        )}
        {stats.total > 0 && hayCanales && (
          <select
            aria-label="Filtrar por canal"
            value={canal ?? ''}
            onChange={e => setCanal(e.target.value || null)}
            className="min-h-[44px] px-3 rounded-[10px] border border-gray-300 bg-white text-sm text-gray-900 outline-none focus:border-brand-700"
          >
            <option value="">Todos los canales</option>
            {canales.map(c => <option key={c.id} value={c.slug}>{c.name}</option>)}
            {refsSueltos.map(r => <option key={r} value={r}>?ref={r}</option>)}
            <option value={NO_CHANNEL}>Sin canal</option>
          </select>
        )}
        {/* Todos los leads (no solo los cargados): lo arma el servidor. */}
        {stats.total > 0 && <a href={withActiveProject('/api/admin/leads/exportar', activeProjectId)} download="leads.csv" className={`${btnSecondary} max-sm:hidden sm:ml-auto`}>Exportar CSV</a>}
      </div>

      <div aria-live="polite" className="empty:hidden flex justify-center -my-2">
        {nuevas > 0 && (
          <button type="button" onClick={() => setReload(r => r + 1)} className="min-h-[40px] px-4 rounded-full bg-brand-700 text-white text-sm font-semibold shadow-[0_6px_18px_rgba(23,25,26,.18)] hover:bg-brand-800">
            {nuevas === 1 ? 'Llegó 1 consulta nueva' : `Llegaron ${nuevas.toLocaleString('es-AR')} consultas nuevas`} · Ver
          </button>
        )}
      </div>

      {error && <p role="alert" className="m-0 -mt-3 text-sm text-red-700">No se pudieron actualizar los leads. <button type="button" onClick={() => setReload(r => r + 1)} className="font-semibold underline">Reintentar</button></p>}

      {stats.total === 0 ? (
        <Card className="flex flex-col gap-1.5">
          <h2 className="m-0 text-[15px] font-semibold text-gray-900">Todavía no hay leads.</h2>
          <p className="m-0 text-sm text-gray-600">Van a aparecer acá apenas alguien complete el formulario de contacto en el sitio o el bot de WhatsApp avise de un interesado.</p>
        </Card>
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          {/* Escritorio: tablero por etapa, con arrastrar y soltar. */}
          <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
            <div className="hidden md:block overflow-x-auto pb-2 -mx-1 px-1">
              <div className="grid gap-3.5 items-start" style={{ gridTemplateColumns: 'repeat(4, minmax(232px, 1fr))', minWidth: 976 }}>
                {COLUMNS.map((column, ci) => {
                  const col = tablero.columns[column.id];
                  return (
                    <section key={column.id} aria-label={column.label} className="flex flex-col gap-2.5 rounded-2xl p-3 bg-[#ECE9E3] min-h-[440px]">
                      <div className="flex items-center gap-2 px-1.5 pt-1.5 pb-1">
                        <span className="w-[9px] h-[9px] rounded-full" style={{ background: column.dot }} aria-hidden="true" />
                        <h2 className="m-0 flex-1 text-[15px] font-semibold text-gray-900">{column.label}</h2>
                        <Contador tono="white">{col.total.toLocaleString('es-AR')}</Contador>
                      </div>
                      <DroppableColumn id={column.id}>
                        {col.leads.map(lead => (
                          <DraggableLeadCard key={lead.id} lead={lead} fija={verDescartados} selected={selected?.id === lead.id} onSelect={() => setSelectedId(lead.id)} onVerChat={handleVerChat} />
                        ))}
                        {col.leads.length === 0 && (
                          <div className="rounded-xl px-3 py-5 text-center text-[13px] leading-relaxed text-gray-500 border-[1.5px] border-dashed border-gray-300">
                            {verDescartados ? 'Ninguna descartada en esta etapa.' : ci === 0 ? 'Los leads nuevos entran acá.' : 'Arrastrá una tarjeta hasta acá.'}
                          </div>
                        )}
                        {masDe(column.id)}
                      </DroppableColumn>
                    </section>
                  );
                })}
              </div>
            </div>

            <DragOverlay>
              {activeLead ? (
                <div style={{ width: 232 }} className={`${CARD_CLASS} border border-gray-200 shadow-[0_14px_30px_rgba(23,25,26,.22)] cursor-grabbing`}>
                  <div className="px-3.5 pt-3.5 pb-3 flex flex-col gap-2"><LeadCardBody lead={activeLead} /></div>
                  <LeadCardPie lead={activeLead} replica />
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>

          {/* Celular: primero los que esperan respuesta, después cada etapa. */}
          <div className="md:hidden flex flex-col gap-6">
            {!verDescartados && tablero.columns.nuevo.leads.length > 0 && (
              <section className="flex flex-col gap-3">
                <div className="flex items-baseline gap-2 px-1">
                  <h2 className="m-0 text-base font-semibold text-gray-900">Sin contactar</h2>
                  <span className="text-[13px] text-gray-600">{tablero.columns.nuevo.total.toLocaleString('es-AR')} · respondé primero</span>
                </div>
                {tablero.columns.nuevo.leads.map(l => (
                  <TarjetaMovil key={l.id} lead={l} onAbrir={() => setSelectedId(l.id)} onVerChat={handleVerChat} onContactado={() => updateLeadStatus(l.id, 'contactado')} />
                ))}
                {masDe('nuevo')}
              </section>
            )}
            {COLUMNS.filter(c => (verDescartados || c.id !== 'nuevo') && tablero.columns[c.id].leads.length > 0).map(col => (
              <section key={col.id} className="flex flex-col gap-3">
                <div className="flex items-baseline gap-2 px-1">
                  <span className="w-2 h-2 rounded-full shrink-0 self-center" style={{ background: col.dot }} aria-hidden="true" />
                  <h2 className="m-0 text-base font-semibold text-gray-900">{col.label}</h2>
                  <span className="text-[13px] text-gray-600">{tablero.columns[col.id].total.toLocaleString('es-AR')}</span>
                </div>
                <ul className="m-0 p-0 list-none rounded-2xl border border-gray-200 bg-white divide-y divide-gray-100 overflow-hidden">
                  {tablero.columns[col.id].leads.map(l => (
                    <li key={l.id}>
                      <button type="button" onClick={() => setSelectedId(l.id)} className="w-full text-left flex items-center gap-3 px-3.5 py-3 min-h-[64px]">
                        <Avatar nombre={l.name} tono="neutral" size={40} />
                        <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                          <span className="text-[15px] font-semibold text-gray-900 truncate">{l.name ?? 'Sin nombre'}</span>
                          <span className="text-[13px] text-gray-600 truncate">{l.unit_name ?? 'Consulta general'}</span>
                        </span>
                        <span className="text-xs text-gray-500 shrink-0">{hace(l.created_at)}</span>
                        <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                {masDe(col.id)}
              </section>
            ))}
            {!hayResultados && <p className="m-0 text-[13px] text-gray-600 px-1">No hay leads que coincidan.</p>}
          </div>
          {!hayResultados && <p className="hidden md:block m-0 mt-3 text-[13px] text-gray-600 px-1">No hay leads que coincidan.</p>}
        </div>
      )}

      {selected && (
        <LeadDetail
          lead={selected}
          proxima={proximaDe(selected)}
          onClose={() => setSelectedId(null)}
          onWhatsApp={() => handleWhatsApp(selected)}
          onMove={status => updateLeadStatus(selected.id, status)}
          onDescarte={() => toggleDescarte(selected)}
          onAbrir={id => setSelectedId(id)}
          descartando={descartando}
          onVerVisitas={() => router.replace('?tab=visitas', { scroll: false })}
        />
      )}
    </div>
    </RepetidosContext.Provider>
    </ProximasContext.Provider>
    </CanalesContext.Provider>
    </UnitsContext.Provider>
  );
}

/** Ficha del lead elegido: panel a la derecha (en el celular, pantalla completa con acciones abajo). */
// Las otras consultas de la misma persona en el proyecto (mismo teléfono o
// mail), para la ficha. Si falla, la sección no aparece.
function useOtrasConsultas(leadId: string): Lead[] {
  const activeProjectId = useActiveProjectId();
  const [res, setRes] = useState<{ id: string; leads: Lead[] } | null>(null);
  useEffect(() => {
    let vivo = true;
    fetch(withActiveProject(`/api/admin/leads?relacionadas=${encodeURIComponent(leadId)}`, activeProjectId))
      .then(r => (r.ok ? r.json() : null))
      .then((d: { leads?: Lead[] } | null) => { if (vivo) setRes({ id: leadId, leads: d?.leads ?? [] }); })
      .catch(() => { if (vivo) setRes({ id: leadId, leads: [] }); });
    return () => { vivo = false; };
  }, [leadId, activeProjectId]);
  return res?.id === leadId ? res.leads : [];
}

function LeadDetail({ lead, proxima, onClose, onWhatsApp, onMove, onVerVisitas, onDescarte, descartando, onAbrir }: {
  lead: Lead;
  proxima: ProximaVisita | null;
  onClose: () => void;
  onWhatsApp: () => void;
  onMove: (status: string) => void;
  onVerVisitas: () => void;
  /** Descarta la consulta, o la recupera si ya está descartada. */
  onDescarte: () => void;
  descartando: boolean;
  /** Abre otra consulta (una de la misma persona). */
  onAbrir: (id: string) => void;
}) {
  const descartada = !!lead.discarded_at;
  const otras = useOtrasConsultas(lead.id);
  const ci = Math.max(0, COLUMNS.findIndex(c => c.id === estadoDe(lead)));
  const column = COLUMNS[ci];
  const unit = useLeadUnit(lead.unit_name);
  const typology = unit ? unitTypology(unit) : null;
  const area = unit ? (unit.total_area ?? unit.inner_area) : null;
  const unitHref = unit?.building_id ? `/admin/edificios/${unit.building_id}/pisos/${unit.floor_id}/unidades/${unit.id}` : '/admin/inventory';
  const contactBtn = 'min-h-[44px] px-3 rounded-[10px] text-sm flex items-center justify-center gap-2';
  const canal = useCanalDe(lead);
  const tags = leadTags(lead);
  const cerrarRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    cerrarRef.current?.focus();
  }, [lead.id]);

  return (
    <aside
      aria-label="Ficha del lead"
      className="fixed inset-0 sm:inset-y-0 sm:left-auto sm:right-0 z-50 w-full sm:w-[420px] bg-white sm:border-l border-gray-200 shadow-[-24px_0_48px_rgba(23,25,26,0.10)] overflow-y-auto flex flex-col"
    >
      <div className="flex-1 flex flex-col gap-6 px-5 sm:px-7 pt-5 sm:pt-6 pb-28 sm:pb-8">
        <div className="flex items-start gap-3.5">
          <Avatar nombre={lead.name} size={52} />
          <div className="flex-1 min-w-0">
            <h2 className="m-0 font-display text-2xl leading-tight font-semibold tracking-[-0.02em] text-gray-900 break-words">{lead.name ?? 'Sin nombre'}</h2>
            <div className="text-sm text-gray-600 mt-1">Llegó {haceFrase(lead.created_at)}{canal ? ` por ${canal}` : ''}{lead.unit_name ? ` · desde la ficha de ${lead.unit_name}` : tags[0] ? ` · ${tags[0]}` : ''}</div>
          </div>
          <button ref={cerrarRef} type="button" onClick={onClose} aria-label="Cerrar ficha" className="w-10 h-10 shrink-0 rounded-[10px] border border-gray-200 bg-white flex items-center justify-center text-gray-900 hover:border-gray-400">
            <X className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </div>

        {/* Contacto: arriba en la computadora, fijo abajo en el celular. */}
        <div className="fixed sm:static left-0 right-0 bottom-0 z-10 bg-white border-t sm:border-0 border-gray-200 px-4 pt-3 pb-5 sm:p-0 grid grid-cols-[1fr_auto_auto] sm:grid-cols-3 gap-2">
          {(lead.phone || lead.wa_conversacion_id)
            ? <button type="button" onClick={onWhatsApp} className={`${contactBtn} bg-brand-700 text-white font-semibold hover:bg-brand-800`}><MessageCircle className="w-[18px] h-[18px]" aria-hidden="true" />WhatsApp</button>
            : <span className="hidden sm:block" />}
          {lead.phone
            ? <a href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`} aria-label="Llamar" className={`${contactBtn} min-w-[48px] border border-gray-300 bg-white text-gray-900 font-medium hover:border-gray-400`}><Phone className="w-[18px] h-[18px]" aria-hidden="true" /><span className="hidden sm:inline">Llamar</span></a>
            : <span className="hidden sm:block" />}
          {lead.email
            ? <a href={`mailto:${lead.email}`} aria-label="Email" className={`${contactBtn} min-w-[48px] border border-gray-300 bg-white text-gray-900 font-medium hover:border-gray-400`}><Mail className="w-[18px] h-[18px]" aria-hidden="true" /><span className="hidden sm:inline">Email</span></a>
            : <span className="hidden sm:block" />}
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex justify-between items-center gap-3">
            <h3 className="m-0 text-sm font-semibold text-gray-900">Etapa</h3>
            {lead.calificacion && <PillInteres t={lead.calificacion.temperatura} />}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {COLUMNS.map((c, i) => (
              <div key={c.id} className="flex flex-col gap-1.5 min-w-0">
                <span aria-hidden="true" className={`block h-1.5 rounded-full ${i <= ci ? 'bg-brand-700' : 'bg-gray-200'}`} />
                <span className={`text-xs leading-tight ${i === ci ? 'font-semibold text-gray-900' : 'text-gray-500'}`}>{c.label}</span>
              </div>
            ))}
          </div>
          {descartada && (
            <div className="flex flex-col gap-2.5 rounded-xl bg-gray-100 px-4 py-3.5">
              <p className="m-0 text-sm text-gray-700">Esta consulta está descartada. Recuperala para seguir trabajándola.</p>
              <button type="button" disabled={descartando} onClick={onDescarte} className="self-start min-h-[40px] px-3.5 rounded-[10px] border border-gray-900 bg-white text-sm font-semibold text-gray-900 hover:bg-gray-50 disabled:opacity-60">
                Recuperar consulta
              </button>
            </div>
          )}
          {!descartada && column.next && (
            <button type="button" onClick={() => onMove(COLUMNS[ci + 1].id)} className="min-h-[44px] rounded-[10px] border border-gray-900 bg-white text-sm font-semibold text-gray-900 flex items-center justify-center gap-2 hover:bg-gray-50">
              {column.next}<ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {!descartada && ci > 0 && (
            <button type="button" onClick={() => onMove(COLUMNS[ci - 1].id)} className="self-start min-h-[32px] text-[13px] text-gray-600 hover:text-gray-900 underline-offset-2 hover:underline">
              Volver a {COLUMNS[ci - 1].label.toLowerCase()}
            </button>
          )}
        </div>

        {proxima && (
          <button type="button" onClick={onVerVisitas} className="flex gap-3 items-center rounded-xl bg-gray-100 px-4 py-3.5 text-left hover:bg-[#ECE9E3]">
            <span className="w-10 h-10 rounded-[10px] bg-white flex items-center justify-center text-brand-700 shrink-0"><CalendarDays className="w-5 h-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-gray-600">{proxima.porConfirmar ? 'Visita · por confirmar' : 'Visita confirmada'}</span>
              <span className="block text-[15px] font-semibold text-gray-900 mt-0.5 first-letter:uppercase">{proxima.texto}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
          </button>
        )}

        {(lead.unit_name || lead.message) && (
          <div className="rounded-xl border border-gray-200 overflow-hidden">
            {lead.unit_name && (
              <div className="flex flex-col gap-2 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 text-sm font-semibold text-gray-900">Unidad {unit?.code ?? lead.unit_name}{typology ? ` · ${typology}` : ''}</span>
                  <Link href={unitHref} className="shrink-0 text-sm font-medium text-gray-900 underline underline-offset-2">Abrir</Link>
                </div>
                {unit && (
                  <div className="flex items-center gap-x-2 gap-y-1 flex-wrap text-[13px] text-gray-600">
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${STATUS_PILL[unit.status].cls}`}>{STATUS_PILL[unit.status].label}</span>
                    {area ? <span>{Math.round(area)} m²</span> : null}
                    {unit.price ? <span className="font-semibold text-gray-900">{unit.currency ?? 'USD'} {new Intl.NumberFormat('es-AR').format(unit.price)}</span> : null}
                  </div>
                )}
              </div>
            )}
            {lead.message && (
              <p className={`m-0 px-4 py-3 text-sm leading-relaxed text-gray-700 ${lead.unit_name ? 'border-t border-gray-100' : ''}`}>“{lead.message}”</p>
            )}
          </div>
        )}

        {otras.length > 0 && (
          <section aria-label="Otras consultas de esta persona" className="flex flex-col gap-2.5">
            <h3 className="m-0 text-sm font-semibold text-gray-900">Otras consultas de esta persona</h3>
            <p className="m-0 -mt-1 text-[13px] text-gray-600">Mismo teléfono o mail. Fijate quién la atiende antes de escribirle.</p>
            <ul className="m-0 p-0 list-none rounded-xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
              {otras.map(o => {
                const etapa = LEAD_STAGE_LABEL_ONE[estadoDe(o) as LeadStage];
                return (
                  <li key={o.id}>
                    <button type="button" onClick={() => onAbrir(o.id)} className="w-full text-left flex items-center gap-3 px-3.5 py-2.5 min-h-[52px] hover:bg-gray-50">
                      <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                        <span className="text-sm font-medium text-gray-900 truncate">{o.unit_name ?? 'Consulta general'}</span>
                        <span className="text-[13px] text-gray-600 truncate">{[o.discarded_at ? 'Descartada' : etapa, `llegó ${haceFrase(o.created_at)}`].filter(Boolean).join(' · ')}</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {lead.calificacion && (
          <div className="flex flex-col gap-2.5">
            <h3 className="m-0 text-sm font-semibold text-gray-900">Lo que contó por WhatsApp</h3>
            <dl className="m-0 grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
              {filasCalificacion(lead.calificacion).filter(([k]) => k !== 'Interés').map(([k, v]) => (
                <Fragment key={k}>
                  <dt className="text-gray-600">{k}</dt>
                  <dd className="m-0 font-medium text-gray-900 first-letter:uppercase">{v}</dd>
                </Fragment>
              ))}
            </dl>
          </div>
        )}

        <div className="flex flex-col gap-2.5 pt-5 border-t border-gray-100">
          <h3 className="m-0 text-sm font-semibold text-gray-900">Contacto</h3>
          <dl className="m-0 grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
            {lead.phone && <><dt className="text-gray-600">Teléfono</dt><dd className="m-0 text-gray-900 truncate tabular-nums">{lead.phone}</dd></>}
            {lead.email && <><dt className="text-gray-600">Email</dt><dd className="m-0 text-gray-900 truncate">{lead.email}</dd></>}
            {tags.length > 0 && <><dt className="text-gray-600">Origen</dt><dd className="m-0 text-gray-900">{tags.join(' · ')}</dd></>}
            <dt className="text-gray-600">Fecha</dt><dd className="m-0 text-gray-900">{new Date(lead.created_at).toLocaleString('es-AR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</dd>
          </dl>
        </div>

        {!descartada && (
          <button type="button" disabled={descartando} onClick={onDescarte} className="self-start min-h-[36px] text-[13px] text-gray-600 hover:text-gray-900 underline underline-offset-2 disabled:opacity-60">
            Descartar consulta
          </button>
        )}
      </div>
    </aside>
  );
}

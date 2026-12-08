'use client';

import { m } from 'framer-motion';
import { useContentIn } from '@/components/ui/Loaded';
import { useState, useEffect, useMemo, useRef, startTransition } from 'react';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import PolygonCanvas, { type PolygonShape } from '@/components/admin/PolygonCanvas';
import ImageUploader from '@/components/admin/ImageUploader';
import { PlanSkeleton } from '@/components/admin/PanelSkeletons';
import ErrorState from '@/components/ui/ErrorState';
import { useToast } from '@/components/ui/ToastProvider';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useActiveProjectId, withActiveProject } from '@/lib/active-project-context';
import { slugify } from '@/lib/slug';
import { useProjectTypeConfig } from '@/lib/project-type-context';
import { unitAgreement } from '@/lib/project-types';
import { matchRoomByFilename } from '@/lib/guided-structure';
import { uploadPanorama } from '@/lib/panorama-preview';
import { compressImage } from '@/lib/image-compress';
import { uploadViaSignedUrl } from '@/lib/signed-upload';
import type { TourData, TourNode, TourPlanPoint, Room, UnitLevel } from '@/types';
import { roomViewNodes, minimapReadiness, looseTourNodes, type RoomReadiness } from '@/lib/tour-minimap';
import { attachViewToRoom, detachViewFromRoom, incomingLinkCount, deleteTourNode, replaceViewImage, addLooseNode, type RoomViewsResult } from '@/lib/unit-room-views';
import { useViewAim, type PlacerView } from '@/components/admin/rooms/useViewAim';
import PlanViewsLayer from '@/components/admin/rooms/PlanViewsLayer';
import ViewAimPanel from '@/components/admin/rooms/ViewAimPanel';
import RoomChips from '@/components/admin/rooms/RoomChips';
import RoomPanel from '@/components/admin/rooms/RoomPanel';
import MinimapStatus from '@/components/admin/rooms/MinimapStatus';
import LoosePanoramasTray from '@/components/admin/rooms/LoosePanoramasTray';
import type { UnitRow as DbUnitRow } from '@/types/database';
import { levelLabel } from '@/lib/unit-levels';

type CopySourceUnit = Pick<DbUnitRow, 'id' | 'code' | 'room_plan_image' | 'rooms' | 'levels' | 'tour_image_url' | 'tour_data'> & {
  building_name: string | null;
  floor_number: number | null;
};

const PALETTE = ['#83978c', '#968676', '#3b82f6', '#e11d48', '#059669', '#d97706', '#7c3aed', '#0891b2'];

// Una "planta" editable — la planta baja/única vive siempre en
// room_plan_image/rooms (igual que antes de que existiera el tipo casa de
// varios niveles, para no migrar datos); las plantas de más (2+) viven en
// el array `levels`, uno por nivel. Acá se las unifica bajo una misma
// forma para que el resto del componente no tenga que distinguir "la
// planta base" de "una planta extra" en cada handler.
type EditableLevel = { key: 'base' | string; label: string; planImage: string; plan3dImage?: string | null; rooms: Room[] };

// Delimitador de ambientes (dormitorio, cocina, baño, etc.) dentro de una
// unidad — se usa tanto en su propia pantalla standalone
// (unidades/[unitId]/ambientes/page.tsx) como embebido como pestaña dentro de
// "Delimitar deptos en el plano", para tener todo el flujo de delimitación
// (piso → depto → ambientes) en un mismo lugar.
//
// Cuando la unidad tiene más de una planta (floorsCount > 1, hoy solo
// posible en casa), arriba del plano aparece un selector de planta — cada
// una con su propio plano y sus propios ambientes delimitados encima.
interface UnitRoomsEditorProps {
  buildingId: string;
  floorId: string;
  unitId: string;
  onOpenTourEditor?: () => void;
  onTourDataUpdated?: (tourData: TourData | null) => void;
  /** Lo que se acaba de guardar, para que la pantalla de la unidad no quede vieja. */
  onUnitSaved?: (saved: UnitSaved) => void;
}

export type UnitSaved = { room_plan_image?: string | null; rooms?: Room[]; levels?: UnitLevel[]; tour_data?: TourData | null };

// Lo guardado de la unidad que edita esta pantalla.
type UnitSnapshot = { tour: TourData | null; baseImage: string; baseRooms: Room[]; extraLevels: UnitLevel[]; floorsCount: number };

// Un cambio a una planta: su plano, sus ambientes y/o el recorrido (que es
// de toda la unidad). null: no hay nada que guardar.
type LevelChange = { planImage?: string; rooms?: Room[]; tour?: TourData | null };

// Plantas efectivas a mostrar: la base + una por cada planta de más que
// declare floorsCount — si todavía no se cargó nada para una, se le
// ofrece un placeholder vacío en vez de esperar a que exista en la DB.
function levelsOf(d: UnitSnapshot): EditableLevel[] {
  const extra: EditableLevel[] = Array.from({ length: Math.max(0, d.floorsCount - 1) }, (_, i) => {
    const existing = d.extraLevels[i];
    return {
      key: existing?.id ?? `piso-${i + 1}`,
      label: existing?.label ?? levelLabel(i + 1, d.floorsCount),
      planImage: existing?.planImage ?? '',
      plan3dImage: existing?.plan3dImage ?? null,
      rooms: existing?.rooms ?? [],
    };
  });
  return [{ key: 'base', label: 'Planta baja', planImage: d.baseImage, rooms: d.baseRooms }, ...extra];
}

export default function UnitRoomsEditor({
  buildingId,
  floorId,
  unitId,
  onOpenTourEditor,
  onTourDataUpdated,
  onUnitSaved,
}: UnitRoomsEditorProps) {
  const contentIn = useContentIn();
  const typeConfig = useProjectTypeConfig();
  const { unitLabel } = typeConfig;
  const unitLabelLower = unitLabel.toLowerCase();
  const uAgree = unitAgreement(typeConfig);
  const [unitCode, setUnitCode] = useState('');
  const [unitCounts, setUnitCounts] = useState<{ bedrooms: number; bathrooms: number; livingRooms: number }>({
    bedrooms: 1,
    bathrooms: 1,
    livingRooms: 1,
  });
  const [unitTourData, setUnitTourData] = useState<TourData | null>(null);
  const [floorsCount, setFloorsCount] = useState(1);
  const [baseImage, setBaseImage] = useState('');
  const [baseRooms, setBaseRooms] = useState<Room[]>([]);
  const [extraLevels, setExtraLevels] = useState<UnitLevel[]>([]);
  const [activeLevelIdx, setActiveLevelIdx] = useState(0);
  const [points, setPoints] = useState<Record<string, { x: number; y: number }[]>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  // Vista 360° que se está ubicando en el plano (null: el plano dibuja formas).
  const [selectedViewId, setSelectedViewId] = useState<string | null>(null);
  const [mode, setMode] = useState<'point' | 'rectangle'>('rectangle');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [savingShape, setSavingShape] = useState(false);
  const [savingImage, setSavingImage] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [otherUnits, setOtherUnits] = useState<CopySourceUnit[]>([]);
  const [copySourceId, setCopySourceId] = useState('');
  const [copying, setCopying] = useState(false);
  const [batchUpload, setBatchUpload] = useState<{ mode: 'photos' | 'tours'; done: number; total: number; pct: number } | null>(null);
  const [batchUnmatched, setBatchUnmatched] = useState<{ url: string; name: string; mode: 'photos' | 'tours' }[]>([]);
  const [batchDragMode, setBatchDragMode] = useState<'photos' | 'tours' | null>(null);
  const batchPhotosRef = useRef<HTMLInputElement>(null);
  const batchToursRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const activeProjectId = useActiveProjectId();
  const confirmDialog = useConfirm();
  // Lo último guardado, al día aunque el render todavía no se enteró: cada
  // cambio parte de acá (no de lo que había cuando se tocó el botón).
  const dataRef = useRef<UnitSnapshot>({ tour: null, baseImage: '', baseRooms: [], extraLevels: [], floorsCount: 1 });
  // Los guardados van de a uno, en orden: si no, dos cambios seguidos (subir
  // dos 360°, nombrar una vista y ubicarla) se pisan y uno se pierde.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  // El ambiente elegido ahora (una subida que termina tarde lo consulta).
  const activeIdRef = useRef<string | null>(null);

  const load = () => {
    startTransition(() => {
      setLoading(true);
      setLoadError(false);
    });
    fetch(`/api/admin/units/${unitId}`)
      .then(res => res.json())
      .then(unit => {
        dataRef.current = {
          tour: unit.tour_data ?? null,
          baseImage: unit.room_plan_image ?? '',
          baseRooms: unit.rooms ?? [],
          extraLevels: unit.levels ?? [],
          floorsCount: unit.floors_count ?? 1,
        };
        setSelectedViewId(null);
        // Las formas guardadas de la planta baja, y su primer ambiente elegido.
        setPoints(Object.fromEntries((unit.rooms ?? []).map((r: Room) => [r.id, r.polygon ?? []])));
        setActiveId(unit.rooms?.[0]?.id ?? null);
        setUnitCode(unit.code ?? '');
        setUnitCounts({
          bedrooms: Number(unit.bedrooms ?? 1),
          bathrooms: Number(unit.bathrooms ?? 1),
          livingRooms: Number(unit.living_rooms ?? 1),
        });
        setUnitTourData(unit.tour_data ?? null);
        onTourDataUpdated?.(unit.tour_data ?? null);
        setFloorsCount(unit.floors_count ?? 1);
        setBaseImage(unit.room_plan_image ?? '');
        setBaseRooms(unit.rooms ?? []);
        setExtraLevels(unit.levels ?? []);
        setActiveLevelIdx(0);
        setLoading(false);
      })
      .catch((err) => {
        console.error(err);
        setLoadError(true);
        setLoading(false);
      });
  };

  useEffect(load, [unitId]);

  const levels: EditableLevel[] = useMemo(
    () => levelsOf({ tour: null, baseImage, baseRooms, extraLevels, floorsCount }),
    [floorsCount, extraLevels, baseImage, baseRooms]
  );

  const activeLevel = levels[activeLevelIdx] ?? levels[0];
  const roomPlanImage = activeLevel.planImage;
  const rooms = activeLevel.rooms;

  // Cuando cambia la planta activa, el lienzo de delimitación arranca de
  // cero con los puntos ya guardados de esa planta (los de la anterior no
  // aplican a esta imagen) — se resuelve durante el render, comparando
  // contra el índice/clave de planta del render anterior, en vez de en un
  // efecto.
  const [prevActiveLevelIdx, setPrevActiveLevelIdx] = useState(activeLevelIdx);
  const [prevActiveLevelKey, setPrevActiveLevelKey] = useState(activeLevel.key);
  if (activeLevelIdx !== prevActiveLevelIdx || activeLevel.key !== prevActiveLevelKey) {
    setPrevActiveLevelIdx(activeLevelIdx);
    setPrevActiveLevelKey(activeLevel.key);
    setPoints(Object.fromEntries(activeLevel.rooms.map(r => [r.id, r.polygon ?? []])));
    setActiveId(activeLevel.rooms[0]?.id ?? null);
    setSelectedViewId(null);
  }

  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);

  // Elegir otro ambiente vuelve el plano a dibujar formas.
  const selectRoom = (id: string | null) => {
    setActiveId(id);
    setSelectedViewId(null);
  };

  // Unidades candidatas para "copiar diseño": cualquier otra unidad del
  // proyecto que ya tenga ambientes o recorrido 360° cargado.
  useEffect(() => {
    fetch(withActiveProject('/api/admin/units', activeProjectId))
      .then(res => res.json())
      .then((data: CopySourceUnit[]) => {
        setOtherUnits(
          Array.isArray(data)
            ? data.filter(u => u.id !== unitId && (
                (u.rooms?.length ?? 0) > 0 || !!u.room_plan_image
                || (u.levels ?? []).some(l => l.rooms.length > 0 || !!l.planImage)
              ))
            : []
        );
      })
      .catch(() => {});
  }, [unitId, activeProjectId]);

  const handleCopyFromUnit = async () => {
    const source = otherUnits.find(u => u.id === copySourceId);
    if (!source) return;
    const ok = await confirmDialog({ message: `Esto reemplaza los planos de ambientes (todas las plantas) y el recorrido 360° actuales por los de "${source.code}". ¿Continuar?`, confirmLabel: 'Reemplazar' });
    if (!ok) return;
    setCopying(true);
    await queueRef.current;
    const res = await fetch(`/api/admin/units/${unitId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomPlanImage: source.room_plan_image,
        rooms: source.rooms,
        levels: source.levels,
        tourImageUrl: source.tour_image_url,
        tourData: source.tour_data,
      }),
    });
    setCopying(false);
    if (res.ok) {
      toast('Diseño copiado.');
      setCopySourceId('');
      load();
    } else {
      toast('Error al copiar el diseño.', 'error');
    }
  };

  // Guarda un cambio a una planta (por índice). `fn` arma el cambio a partir
  // de lo último guardado, recién cuando le toca su turno en la fila. La
  // planta base vive en room_plan_image/rooms; una planta extra viaja en el
  // array `levels` completo (con las demás intactas), porque la columna es
  // un solo JSONB sin API para tocar un elemento suelto. El recorrido es de
  // toda la unidad y va en el mismo PATCH.
  const mutate = (levelIdx: number, fn: (level: EditableLevel, tour: TourData | null) => LevelChange | null): Promise<boolean> => {
    const job = queueRef.current.then(async () => {
      const d = dataRef.current;
      const lvls = levelsOf(d);
      const idx = lvls[levelIdx] ? levelIdx : 0;
      const change = fn(lvls[idx], d.tour);
      if (!change) return false;
      const body: Record<string, unknown> = {};
      const saved: UnitSaved = {};
      const next: UnitSnapshot = { ...d };
      if (idx === 0) {
        if (change.planImage !== undefined) { next.baseImage = change.planImage; body.roomPlanImage = saved.room_plan_image = change.planImage || null; }
        if (change.rooms !== undefined) { next.baseRooms = change.rooms; body.rooms = saved.rooms = change.rooms; }
      } else if (change.planImage !== undefined || change.rooms !== undefined) {
        next.extraLevels = lvls.slice(1).map((l, i) => ({
          id: l.key,
          label: l.label,
          planImage: i === idx - 1 ? (change.planImage ?? l.planImage) : l.planImage,
          plan3dImage: l.plan3dImage ?? null,
          rooms: i === idx - 1 ? (change.rooms ?? l.rooms) : l.rooms,
        }));
        body.levels = saved.levels = next.extraLevels.map(l => ({ ...l, planImage: l.planImage || null }));
      }
      if (change.tour !== undefined) { next.tour = change.tour; body.tourData = saved.tour_data = change.tour; }
      let ok = false;
      try {
        const res = await fetch(`/api/admin/units/${unitId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        ok = res.ok;
      } catch { ok = false; }
      if (!ok) {
        toast('Error al guardar.', 'error');
        return false;
      }
      dataRef.current = next;
      setBaseImage(next.baseImage);
      setBaseRooms(next.baseRooms);
      setExtraLevels(next.extraLevels);
      if (change.tour !== undefined) {
        setUnitTourData(next.tour);
        onTourDataUpdated?.(next.tour);
      }
      onUnitSaved?.(saved);
      return true;
    });
    queueRef.current = job.catch(() => false);
    return job;
  };

  // Atajos para la planta de ESTE render: un cambio pedido acá (ej. una
  // subida que termina después) se aplica a esta planta aunque mientras
  // tanto se haya pasado a otra.
  const changeLevel = (fn: (level: EditableLevel, tour: TourData | null) => LevelChange | null) => mutate(activeLevelIdx, fn);
  // Solo el recorrido. undefined: nada que guardar; null: recorrido vacío.
  const changeTour = (fn: (tour: TourData | null) => TourData | null | undefined) =>
    mutate(activeLevelIdx, (_, t) => {
      const next = fn(t);
      return next === undefined ? null : { tour: next };
    });

  const updateNode = (nodeId: string, patch: (n: TourNode) => TourNode) =>
    changeTour(t => (t ? { ...t, nodes: t.nodes.map(n => (n.id === nodeId ? patch(n) : n)) } : undefined));

  const handleSaveNodePlan = (nodeId: string, planPoint: TourPlanPoint | undefined) =>
    updateNode(nodeId, n => {
      const next = { ...n };
      if (planPoint) next.planPoint = planPoint;
      else delete next.planPoint;
      return next;
    });

  // Vistas 360° de los ambientes: todo pasa por lib/unit-room-views, que
  // nunca pisa ni borra de costado (una 360° que llega a un ambiente con
  // principal entra como vista extra; quitarla la deja en la bandeja).
  const commitViews = (fn: (level: EditableLevel, tour: TourData | null) => RoomViewsResult | null) =>
    changeLevel((l, t) => {
      const res = fn(l, t);
      return res ? { rooms: res.rooms, tour: res.tour } : null;
    });

  const handleAttachNode = async (roomId: string, nodeId: string) => {
    const ok = await commitViews((l, t) => attachViewToRoom(t, l.rooms, roomId, l.key, { nodeId }));
    if (ok) toast('360° vinculada al ambiente.');
  };

  // Subir una 360° desde el panel del ambiente: entra al recorrido ya
  // vinculada y queda elegida para ubicarla en el plano.
  const handleUploadRoomView = async (room: Room, url: string) => {
    const added: { id?: string } = {};
    const ok = await commitViews((l, t) => {
      const res = attachViewToRoom(t, l.rooms, room.id, l.key, { url });
      const before = new Set((t?.nodes ?? []).map(n => n.id));
      added.id = res.tour.nodes.find(n => !before.has(n.id))?.id;
      return res;
    });
    if (!ok) return;
    // Si mientras subía se eligió otro ambiente, no se lo cambia de golpe:
    // la vista queda en el aviso de "sin ubicar".
    if (added.id && roomPlanImage && activeIdRef.current === room.id) {
      setSelectedViewId(added.id);
      toast('Vista agregada. Tocá el plano donde se sacó.');
    } else {
      toast(`Vista agregada a ${room.name}.`);
    }
  };

  const handleDetachView = async (room: Room, node: TourNode) => {
    const ok = await commitViews((l, t) => (t ? detachViewFromRoom(t, l.rooms, room.id, l.key, node.id) : null));
    if (!ok) return;
    if (selectedViewId === node.id) setSelectedViewId(null);
    toast('Vista quitada: quedó en «Panorámicas sin ambiente».');
  };

  const handleReplaceViewImage = async (node: TourNode, url: string) => {
    const ok = await changeTour(t => (t ? replaceViewImage(t, node.id, url) : undefined));
    if (ok) toast('Imagen cambiada.');
  };

  const handleRenameView = (room: Room, node: TourNode, label: string) => {
    const clean = label.trim();
    if (clean === (node.viewLabel ?? '')) return;
    const isExtra = node.id !== room.tourNodeId;
    updateNode(node.id, n => {
      const next: TourNode = { ...n, viewLabel: clean || undefined };
      // Las extras se ven en la fila de ambientes del visor con su vista.
      if (isExtra) next.name = clean ? `${room.name} · ${clean}` : room.name;
      return next;
    });
  };

  const handleUploadLoose = async (url: string) => {
    const ok = await changeTour(t => addLooseNode(t, url));
    if (ok) toast('360° agregada al recorrido.');
  };

  // Lo único que saca una panorámica del recorrido. Si otras escenas tienen
  // flechas hacia ella, se avisa: se van a quitar.
  const handleDeleteLoose = async (nodeId: string) => {
    if (!unitTourData) return;
    const node = unitTourData.nodes.find(n => n.id === nodeId);
    if (!node) return;
    const links = incomingLinkCount(unitTourData, nodeId);
    const message = links > 0
      ? links === 1
        ? `¿Borrar "${node.name}"? 1 escena tiene una flecha hacia esta; se va a quitar.`
        : `¿Borrar "${node.name}"? ${links} escenas tienen flechas hacia esta; se van a quitar.`
      : `¿Borrar "${node.name}"? Se saca del recorrido 360°.`;
    const confirmed = await confirmDialog({ message, confirmLabel: 'Borrar', danger: true });
    if (!confirmed) return;
    const ok = await changeTour(t => (t?.nodes.some(n => n.id === nodeId) ? deleteTourNode(t, nodeId) : undefined));
    if (ok) toast('Panorámica borrada.');
  };

  const handleSuggestRooms = async () => {
    const suggested: Room[] = [];
    const seen = new Set<string>();
    const pushRoom = (name: string, kind: NonNullable<Room['kind']>) => {
      const id = slugify(name) || `amb-${suggested.length + 1}`;
      if (seen.has(id)) return;
      seen.add(id);
      suggested.push({ id, name, kind, polygon: [] });
    };
    const livings = Math.max(1, unitCounts.livingRooms || 1);
    for (let i = 1; i <= livings; i++) pushRoom(livings > 1 ? `Living ${i}` : 'Living', 'living');
    pushRoom('Cocina', 'kitchen');
    const beds = Math.max(0, unitCounts.bedrooms);
    for (let i = 1; i <= beds; i++) pushRoom(beds > 1 ? `Dormitorio ${i}` : 'Dormitorio', 'bedroom');
    const baths = Math.max(1, Math.round(unitCounts.bathrooms || 1));
    for (let i = 1; i <= baths; i++) pushRoom(baths > 1 ? `Baño ${i}` : 'Baño', 'bathroom');
    pushRoom('Balcón / Exterior', 'other');

    const ok = await changeLevel(() => ({ rooms: suggested }));
    if (ok) {
      setPoints(Object.fromEntries(suggested.map(r => [r.id, []])));
      selectRoom(suggested[0]?.id ?? null);
      toast(`${suggested.length} ambientes creados.`);
    }
  };

  const handleSaveImage = async (url: string) => {
    setSavingImage(true);
    const ok = await changeLevel(() => ({ planImage: url }));
    setSavingImage(false);
    if (ok) toast('Guardado.');
  };

  const handleAddRoom = async () => {
    if (!newRoomName.trim()) return;
    const id = slugify(newRoomName) || 'ambiente';
    if (rooms.some(r => r.id === id)) {
      toast('Ya existe un ambiente con ese nombre.', 'error');
      return;
    }
    const newRoom: Room = { id, name: newRoomName.trim(), polygon: [] };
    const ok = await changeLevel(l => (l.rooms.some(r => r.id === id) ? null : { rooms: [...l.rooms, newRoom] }));
    if (ok) {
      setPoints(prev => ({ ...prev, [id]: [] }));
      selectRoom(id);
      setNewRoomName('');
    }
  };

  const handleRenameRoom = (id: string, name: string) =>
    changeLevel(l => ({ rooms: l.rooms.map(r => (r.id === id ? { ...r, name } : r)) }));

  // Fotos del ambiente (las que se ven en la ficha pública al desplegarlo) —
  // mismo `Room.imageUrl`/`images` que carga el editor de programa de casa;
  // acá se guardan al toque, como el resto de este editor.
  const handleRoomPhotos = async (id: string, updates: Partial<Pick<Room, 'imageUrl' | 'images'>>) => {
    const ok = await changeLevel(l => ({ rooms: l.rooms.map(r => (r.id === id ? { ...r, ...updates } : r)) }));
    if (ok) toast('Foto guardada.');
  };

  const applyRoomAssignments = async (
    uploadMode: 'photos' | 'tours',
    hits: { roomId: string; url: string }[]
  ): Promise<boolean> => {
    if (hits.length === 0) return true;

    if (uploadMode === 'photos') {
      const byRoom = new Map<string, string[]>();
      for (const h of hits) {
        const list = byRoom.get(h.roomId) ?? [];
        list.push(h.url);
        byRoom.set(h.roomId, list);
      }
      return changeLevel(l => ({
        rooms: l.rooms.map(r => {
          const urls = byRoom.get(r.id);
          if (!urls?.length) return r;
          const primary = r.imageUrl || urls[0];
          const rest = r.imageUrl ? urls : urls.slice(1);
          const merged = [...(r.images ?? []), ...rest];
          return { ...r, imageUrl: primary, images: merged.length ? merged : undefined };
        }),
      }));
    }

    // 360°: a un ambiente sin principal le pone la principal; a uno que ya
    // tiene, se la suma como vista extra (no le pisa la imagen).
    return commitViews((l, t) => {
      let acc: RoomViewsResult = { tour: t ?? { initialNodeId: '', nodes: [] }, rooms: l.rooms };
      for (const h of hits) acc = attachViewToRoom(acc.tour, acc.rooms, h.roomId, l.key, { url: h.url });
      return acc;
    });
  };

  const handleBatchRoomUpload = async (uploadMode: 'photos' | 'tours', fileList: FileList | null) => {
    const files = Array.from(fileList ?? []).filter(f => f.type.startsWith('image/'));
    if (files.length === 0 || rooms.length === 0) return;

    setBatchUpload({ mode: uploadMode, done: 0, total: files.length, pct: 0 });
    const folder = uploadMode === 'tours' ? 'tours' : 'units';
    const pcts = new Array<number>(files.length).fill(0);
    const hits: { roomId: string; url: string }[] = [];
    const loose: { url: string; name: string; mode: 'photos' | 'tours' }[] = [];
    let failed = 0;
    let cursor = 0;
    let done = 0;

    const worker = async () => {
      while (cursor < files.length) {
        const idx = cursor++;
        const file = files[idx];
        const onProgress = (pct: number) => {
          pcts[idx] = pct;
          const avg = Math.round(pcts.reduce((a, b) => a + b, 0) / files.length);
          setBatchUpload(prev => (prev ? { ...prev, pct: avg } : prev));
        };
        // Las 360° suben con su versión liviana (queda anotada para el nodo nuevo).
        const res = uploadMode === 'tours'
          ? await uploadPanorama(file, { onProgress })
          : await uploadViaSignedUrl<{ url: string }>('/api/admin/upload', await compressImage(file), { folder }, { onProgress })
              .then(r => (r.ok ? { ok: true as const, url: r.data.url } : r));
        pcts[idx] = 100;
        done += 1;
        if (res.ok) {
          const roomId = matchRoomByFilename(file.name, rooms);
          if (roomId) hits.push({ roomId, url: res.url });
          else loose.push({ url: res.url, name: file.name, mode: uploadMode });
        } else {
          failed += 1;
        }
        const avg = Math.round(pcts.reduce((a, b) => a + b, 0) / files.length);
        setBatchUpload({ mode: uploadMode, done, total: files.length, pct: avg });
      }
    };

    await Promise.all(Array.from({ length: Math.min(3, files.length) }, worker));

    if (loose.length > 0) setBatchUnmatched(prev => [...prev, ...loose]);

    const ok = await applyRoomAssignments(uploadMode, hits);
    setBatchUpload(null);

    if (hits.length === 0 && loose.length === 0) {
      toast('No se pudo subir ningún archivo.', 'error');
      return;
    }
    if (ok) {
      const suffix = loose.length > 0 ? ` · ${loose.length} para asignar` : '';
      const errSuffix = failed > 0 ? ` · ${failed} con error` : '';
      toast(`${hits.length} asignado${hits.length === 1 ? '' : 's'} por nombre${suffix}${errSuffix}.`, failed > 0 && hits.length === 0 ? 'error' : undefined);
    }
  };

  const assignUnmatchedToRoom = async (item: { url: string; name: string; mode: 'photos' | 'tours' }, roomId: string) => {
    const ok = await applyRoomAssignments(item.mode, [{ roomId, url: item.url }]);
    if (ok) {
      setBatchUnmatched(prev => prev.filter(x => x.url !== item.url));
      toast(item.mode === 'tours' ? '360° vinculada al ambiente.' : 'Foto asignada al ambiente.');
    }
  };

  const handleDeleteRoom = async (id: string) => {
    const confirmed = await confirmDialog({ message: '¿Borrar este ambiente? Sus vistas 360° quedan en «Panorámicas sin ambiente».', confirmLabel: 'Borrar ambiente', danger: true });
    if (!confirmed) return;
    const next = rooms.filter(r => r.id !== id);
    // Las vistas extra del ambiente quedan en el recorrido, pero sueltas
    // (igual que la principal): si no, se pegarían a otro ambiente que
    // después se cree con el mismo nombre.
    const ok = await changeLevel((l, t) => {
      const detach = (n: TourNode) => n.roomId === id && (n.roomLevel || 'base') === l.key;
      const nextTour = t?.nodes.some(detach)
        ? { ...t, nodes: t.nodes.map(n => {
            if (!detach(n)) return n;
            const loose = { ...n };
            delete loose.roomId;
            delete loose.roomLevel;
            return loose;
          }) }
        : undefined;
      return { rooms: l.rooms.filter(r => r.id !== id), ...(nextTour ? { tour: nextTour } : {}) };
    });
    if (ok) {
      setPoints(prev => {
        const { [id]: _removed, ...rest } = prev;
        return rest;
      });
      if (activeId === id) selectRoom(next[0]?.id ?? null);
    }
  };

  const handlePointsChange = (id: string, newPoints: { x: number; y: number }[]) => {
    setPoints(prev => ({ ...prev, [id]: newPoints }));
  };

  const handleSaveShape = async (id: string) => {
    setSavingShape(true);
    const polygon = points[id] ?? [];
    const ok = await changeLevel(l => ({ rooms: l.rooms.map(r => (r.id === id ? { ...r, polygon } : r)) }));
    setSavingShape(false);
    if (ok) toast('Guardado.');
  };

  const handleClear = (id: string) => setPoints(prev => ({ ...prev, [id]: [] }));

  // Qué le falta al minimapa, de toda la unidad (todas las plantas).
  const readiness = useMemo(
    () => minimapReadiness({
      roomPlanImage: baseImage,
      rooms: baseRooms,
      levels: levels.slice(1).map(l => ({ id: l.key, label: l.label, planImage: l.planImage, rooms: l.rooms })),
    }, unitTourData),
    [baseImage, baseRooms, levels, unitTourData]
  );
  const roomReadiness = (r: Room): RoomReadiness =>
    readiness.levels.find(l => l.key === activeLevel.key)?.rooms.find(x => x.roomId === r.id)
    ?? { roomId: r.id, name: r.name, hasShape: false, hasView: false, viewsTotal: 0, viewsPlaced: 0 };

  const looseNodes = useMemo(() => looseTourNodes(unitTourData, levels), [unitTourData, levels]);

  // Vistas de los ambientes de esta planta, para ubicarlas en su plano.
  const { placerViews, viewRoom } = useMemo(() => {
    const owner = new Map<string, string>();
    const views: PlacerView[] = rooms.flatMap(r => {
      const vs = roomViewNodes(unitTourData, r, activeLevel.key);
      return vs.map((n, i) => {
        owner.set(n.id, r.id);
        return {
          nodeId: n.id,
          title: vs.length > 1 ? `${r.name} · ${n.viewLabel || `Vista ${i + 1}`}` : r.name,
          imageUrl: n.imageUrl,
          planPoint: n.planPoint,
          initialView: n.initialView,
        };
      });
    });
    return { placerViews: views, viewRoom: owner };
  }, [rooms, unitTourData, activeLevel.key]);

  const selectedView = (roomPlanImage && placerViews.find(v => v.nodeId === selectedViewId)) || null;
  const aim = useViewAim(selectedView, handleSaveNodePlan);

  // Tocar el punto de una vista de otro ambiente en el plano elige también
  // ese ambiente.
  const handleSelectViewOnPlan = (nodeId: string) => {
    const owner = viewRoom.get(nodeId);
    if (owner && owner !== activeId) setActiveId(owner);
    setSelectedViewId(nodeId);
  };

  const shapes: PolygonShape[] = useMemo(
    () => rooms.map((r, i) => ({
      id: r.id,
      label: r.name,
      points: points[r.id] ?? [],
      color: PALETTE[i % PALETTE.length],
    })),
    [rooms, points]
  );

  if (loading) return <PlanSkeleton />;
  if (loadError) return <ErrorState message="No se pudo cargar la unidad." onRetry={load} />;

  const activeIdx = rooms.findIndex(r => r.id === activeId);
  const activeRoom = activeIdx >= 0 ? rooms[activeIdx] : null;
  // Aviso sobre el plano: vistas 360° que faltan ubicar, primero las del
  // ambiente elegido (si no tiene, las del primero que tenga).
  const unplaced = placerViews.filter(v => !v.planPoint);
  const pendingRoomId = unplaced.some(v => viewRoom.get(v.nodeId) === activeId)
    ? activeId
    : (unplaced[0] ? viewRoom.get(unplaced[0].nodeId) ?? null : null);
  const pendingViews = unplaced.filter(v => viewRoom.get(v.nodeId) === pendingRoomId);
  const pendingRoom = rooms.find(r => r.id === pendingRoomId);
  const tourLinkClass = 'px-4 py-2 bg-gray-900 text-white text-sm font-medium rounded-lg hover:bg-gray-800 transition-colors whitespace-nowrap';

  return (
    <m.div {...contentIn} className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="m-0 font-display text-[22px] font-semibold tracking-[-0.02em] text-gray-900">Ambientes — {unitCode}</h2>
            <MinimapStatus readiness={readiness} />
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Elegí un ambiente: dibujá su forma sobre el plano {uAgree.del} {unitLabelLower} y, en el panel, subí sus fotos y sus vistas 360°. Cada vista se ubica tocando el plano donde se sacó; así se arma el minimapa del recorrido.
          </p>
        </div>
        {onOpenTourEditor ? (
          <button type="button" onClick={onOpenTourEditor} className={tourLinkClass}>
            Recorrido 360° (avanzado) →
          </button>
        ) : (
          <Link href={`/admin/edificios/${buildingId}/pisos/${floorId}/unidades/${unitId}/tour`} className={tourLinkClass}>
            Recorrido 360° (avanzado) →
          </Link>
        )}
      </div>

      {levels.length > 1 && (
        <div className="flex items-center gap-1 bg-gray-100 rounded-xl p-1 w-fit">
          {levels.map((l, i) => (
            <button
              key={l.key}
              onClick={() => setActiveLevelIdx(i)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${activeLevelIdx === i ? 'bg-white text-gray-900 shadow' : 'text-gray-500 hover:text-gray-700'}`}
            >
              {l.label}{!l.planImage && <span className="text-amber-800 ml-1">·</span>}
            </button>
          ))}
        </div>
      )}

      {otherUnits.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="text-sm text-gray-600 flex-1">
            ¿{uAgree.Esta} {unitLabel} tiene el mismo diseño que otra ya cargada? Copiá su plano de ambientes (todas las plantas) y recorrido 360° en vez de rehacerlo.
          </p>
          <div className="flex gap-2 w-full sm:w-auto">
            <select
              value={copySourceId}
              onChange={e => setCopySourceId(e.target.value)}
              className="flex-1 sm:w-64 text-sm border border-gray-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-brand-500 outline-none"
            >
              <option value="">Elegir unidad de referencia...</option>
              {otherUnits.map(u => (
                <option key={u.id} value={u.id}>
                  {u.code}{u.building_name ? ` · ${u.building_name}` : ''}{u.floor_number != null ? ` · Piso ${u.floor_number}` : ''}
                </option>
              ))}
            </select>
            <button
              onClick={handleCopyFromUnit}
              disabled={!copySourceId || copying}
              className="text-sm px-4 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-800 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              {copying ? 'Copiando...' : 'Copiar diseño'}
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200">
          <h3 className="text-lg font-semibold text-gray-900">Plano de ambientes{levels.length > 1 ? ` — ${activeLevel.label}` : ''}</h3>
        </div>
        <div className="p-6">
          <ImageUploader value={roomPlanImage} onChange={handleSaveImage} folder="floorplans" />
          {savingImage && <p className="text-xs text-gray-400 mt-2">Guardando...</p>}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start">
        <div className="space-y-4 min-w-0">
          {/* El plano: dibujar la forma del ambiente elegido, o ubicar una de
              sus vistas 360° (mismo plano, otro modo). */}
          {!roomPlanImage ? (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-10 text-center text-gray-400">
              Cargá el plano de ambientes de arriba para poder delimitarlos. Mientras tanto, podés crear los ambientes y subirles fotos y 360°.
            </div>
          ) : selectedView ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-xl border-[1.5px] border-gray-900 bg-white p-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={selectedView.imageUrl} alt="" className="w-20 h-10 shrink-0 rounded-lg object-cover bg-gray-100" />
                <p className="m-0 flex-1 min-w-0 text-sm text-gray-700 leading-snug">
                  Ubicando <strong className="font-semibold text-gray-900">{selectedView.title}</strong>:{' '}
                  {selectedView.planPoint
                    ? 'tocá otro lugar del plano para moverla, y girá el cono desde el panel.'
                    : 'tocá el plano donde estaba la cámara cuando se sacó.'}
                </p>
                <button type="button" onClick={() => setSelectedViewId(null)} className="shrink-0 text-xs px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors">
                  Volver a la forma
                </button>
              </div>
              <PlanViewsLayer
                planImage={roomPlanImage}
                rooms={rooms}
                views={placerViews}
                selectedId={selectedView.nodeId}
                aim={aim}
                onSelect={handleSelectViewOnPlan}
                highlightRoomId={activeId}
              />
            </div>
          ) : (
            <div className="space-y-3">
              {pendingRoom && pendingViews.length > 0 && (
                <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pendingViews[0].imageUrl} alt="" className="w-20 h-10 shrink-0 rounded-lg object-cover bg-gray-100" />
                  <p className="m-0 flex-1 min-w-0 text-sm text-amber-900 leading-snug">
                    <strong className="font-semibold">{pendingRoom.name}</strong> tiene {pendingViews.length} {pendingViews.length === 1 ? 'vista 360° sin ubicar' : 'vistas 360° sin ubicar'}.{' '}
                    {pendingViews.length === 1 ? 'Ubicala' : 'Ubicalas'} en el plano para que {pendingViews.length === 1 ? 'aparezca' : 'aparezcan'} en el minimapa.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSelectViewOnPlan(pendingViews[0].nodeId)}
                    className="shrink-0 h-8 px-3 rounded-lg bg-gray-900 text-white text-xs font-medium hover:bg-gray-800 transition-colors"
                  >
                    Ubicar ahora
                  </button>
                </div>
              )}
              <div className="flex items-center gap-3 flex-wrap">
                <p className="m-0 text-sm text-gray-700 flex-1 min-w-0">
                  {activeRoom
                    ? <>Dibujando la forma de <strong className="font-semibold text-gray-900">{activeRoom.name}</strong></>
                    : 'Elegí un ambiente para dibujar su forma'}
                </p>
                <div className="flex items-center gap-1 bg-gray-100 rounded-xl p-1 w-fit">
                  <button
                    onClick={() => setMode('rectangle')}
                    className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${mode === 'rectangle' ? 'bg-white text-gray-900 shadow' : 'text-gray-500 hover:text-gray-700'}`}
                  >
                    Rectángulo
                  </button>
                  <button
                    onClick={() => setMode('point')}
                    className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${mode === 'point' ? 'bg-white text-gray-900 shadow' : 'text-gray-500 hover:text-gray-700'}`}
                  >
                    Forma libre
                  </button>
                </div>
              </div>
              <PolygonCanvas imageUrl={roomPlanImage} shapes={shapes} activeId={activeId} mode={mode} onPointsChange={handlePointsChange} onComplete={handleSaveShape} onShapeSelect={selectRoom} />
            </div>
          )}

          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 space-y-3">
            <h3 className="m-0 font-semibold text-gray-900 text-sm">Ambientes</h3>
            {rooms.length > 0 ? (
              <RoomChips
                rooms={rooms.map((r, i) => ({ room: r, color: PALETTE[i % PALETTE.length], readiness: roomReadiness(r) }))}
                activeId={activeId}
                onSelect={selectRoom}
                onDropNode={handleAttachNode}
              />
            ) : (
              <div className="text-center space-y-2.5 py-2">
                <p className="m-0 text-gray-500 text-sm">Todavía no hay ambientes cargados.</p>
                <button
                  type="button"
                  onClick={handleSuggestRooms}
                  className="inline-flex items-center h-8 px-3.5 rounded-lg bg-gray-900 text-white text-xs font-medium hover:bg-gray-800 transition-colors"
                >
                  Sugerir ambientes desde ficha
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={newRoomName}
                onChange={e => setNewRoomName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddRoom(); } }}
                placeholder="Nuevo ambiente (ej: Dormitorio)"
                className="flex-1 text-sm px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-brand-500 outline-none"
              />
              <button onClick={handleAddRoom} className="shrink-0 text-sm px-4 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-800 transition-colors whitespace-nowrap">
                + Agregar
              </button>
            </div>

            {rooms.length > 0 && (
              <div className="space-y-2">
                <input
                  ref={batchPhotosRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={e => { handleBatchRoomUpload('photos', e.target.files); e.target.value = ''; }}
                />
                <input
                  ref={batchToursRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={e => { handleBatchRoomUpload('tours', e.target.files); e.target.value = ''; }}
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!!batchUpload}
                    onClick={() => batchPhotosRef.current?.click()}
                    onDragOver={e => { e.preventDefault(); setBatchDragMode('photos'); }}
                    onDragLeave={() => setBatchDragMode(null)}
                    onDrop={e => {
                      e.preventDefault();
                      setBatchDragMode(null);
                      if (e.dataTransfer.files?.length) handleBatchRoomUpload('photos', e.dataTransfer.files);
                    }}
                    className={`px-2.5 py-2 rounded-lg border border-dashed text-[11px] font-medium text-center transition-colors disabled:opacity-50 ${
                      batchDragMode === 'photos'
                        ? 'border-brand-600 bg-brand-50 text-brand-800'
                        : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                    }`}
                  >
                    {batchUpload?.mode === 'photos'
                      ? `Fotos ${batchUpload.done}/${batchUpload.total}${batchUpload.pct > 0 ? ` (${batchUpload.pct}%)` : ''}…`
                      : 'Soltar fotos por nombre'}
                  </button>
                  <button
                    type="button"
                    disabled={!!batchUpload}
                    onClick={() => batchToursRef.current?.click()}
                    onDragOver={e => { e.preventDefault(); setBatchDragMode('tours'); }}
                    onDragLeave={() => setBatchDragMode(null)}
                    onDrop={e => {
                      e.preventDefault();
                      setBatchDragMode(null);
                      if (e.dataTransfer.files?.length) handleBatchRoomUpload('tours', e.dataTransfer.files);
                    }}
                    className={`px-2.5 py-2 rounded-lg border border-dashed text-[11px] font-medium text-center transition-colors disabled:opacity-50 ${
                      batchDragMode === 'tours'
                        ? 'border-brand-600 bg-brand-50 text-brand-800'
                        : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                    }`}
                  >
                    {batchUpload?.mode === 'tours'
                      ? `360° ${batchUpload.done}/${batchUpload.total}${batchUpload.pct > 0 ? ` (${batchUpload.pct}%)` : ''}…`
                      : 'Soltar 360° por nombre'}
                  </button>
                </div>
                {batchUpload && (
                  <div className="h-1 w-full bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gray-900 transition-[width] duration-150"
                      style={{ width: `${Math.max(8, batchUpload.pct)}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            {batchUnmatched.length > 0 && (
              <div className="px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] text-amber-800 font-medium">
                  <span>{batchUnmatched.length} {batchUnmatched.length === 1 ? 'archivo sin coincidencia' : 'archivos sin coincidencia'} — elegí el ambiente</span>
                  <button type="button" onClick={() => setBatchUnmatched([])} className="underline">
                    Descartar
                  </button>
                </div>
                <div className="space-y-1.5">
                  {batchUnmatched.map(item => (
                    <div key={item.url} className="flex items-center gap-2 p-1.5 rounded-lg bg-white border border-amber-200">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={item.url} alt="" className="w-9 h-9 rounded object-cover shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="m-0 text-[11px] text-gray-700 truncate" title={item.name}>{item.name}</p>
                        <p className="m-0 text-[10px] text-gray-400">{item.mode === 'tours' ? 'Panorámica 360°' : 'Foto'}</p>
                      </div>
                      <select
                        value=""
                        aria-label={`Asignar ${item.name} a ambiente`}
                        onChange={e => e.target.value && assignUnmatchedToRoom(item, e.target.value)}
                        className="h-7 px-2 text-[11px] border border-gray-200 rounded-md bg-white outline-none focus:ring-2 focus:ring-brand-500 max-w-[125px]"
                      >
                        <option value="">Asignar…</option>
                        {rooms.map(r => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <LoosePanoramasTray
              nodes={looseNodes}
              rooms={rooms}
              onAssign={(nodeId, roomId) => handleAttachNode(roomId, nodeId)}
              onDelete={handleDeleteLoose}
              onUpload={handleUploadLoose}
            />
          </div>
        </div>

        {activeRoom ? (
          <RoomPanel
            key={`${activeLevel.key}:${activeRoom.id}`}
            room={activeRoom}
            color={PALETTE[activeIdx % PALETTE.length]}
            readiness={roomReadiness(activeRoom)}
            hasPlan={!!roomPlanImage}
            pointCount={points[activeRoom.id]?.length ?? 0}
            savingShape={savingShape}
            views={roomViewNodes(unitTourData, activeRoom, activeLevel.key)}
            primaryId={activeRoom.tourNodeId}
            selectedViewId={selectedView?.nodeId ?? null}
            aimSlot={selectedView ? <ViewAimPanel view={selectedView} aim={aim} /> : null}
            onRename={name => handleRenameRoom(activeRoom.id, name)}
            onDelete={() => handleDeleteRoom(activeRoom.id)}
            onClearShape={() => handleClear(activeRoom.id)}
            onSaveShape={() => handleSaveShape(activeRoom.id)}
            onPhotos={updates => handleRoomPhotos(activeRoom.id, updates)}
            onSelectView={nodeId => {
              if (nodeId && !roomPlanImage) { toast('Subí el plano de la planta para ubicar la vista.', 'error'); return; }
              setSelectedViewId(nodeId);
            }}
            onUploadView={url => handleUploadRoomView(activeRoom, url)}
            onRenameView={(n, label) => handleRenameView(activeRoom, n, label)}
            onReplaceViewImage={(n, url) => handleReplaceViewImage(n, url)}
            onDetachView={n => handleDetachView(activeRoom, n)}
          />
        ) : (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 text-center text-sm text-gray-500">
            Elegí un ambiente para cargar su forma, fotos y vistas 360°.
          </div>
        )}
      </div>
    </m.div>
  );
}

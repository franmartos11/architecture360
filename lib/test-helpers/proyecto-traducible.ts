// Proyecto con un poco de todo lo traducible, para los tests de
// lib/i18n/contenido (multi-idioma, etapa 2).
import type { Project, Unit, Building, Amenity } from '@/types';

export function proyectoDePrueba(over: Partial<Project> = {}): Project {
  const unit = {
    id: 'A1', dbId: 'uuid-1', name: 'A1', modelName: 'DUET 106', buildingId: 'b1', floorId: 'f1', floor: 3,
    type: '2 dormitorios', status: 'available', totalArea: 60, innerArea: 50, balconyArea: 10, externalArea: 0,
    bedrooms: 2, bathrooms: 1, hasServiceRoom: false,
    otherRoomsDescription: 'Lavadero cubierto',
    rooms: [{ id: 'r1', name: 'Dormitorio principal', notes: 'Con vista al parque' }],
    levels: [{ id: 'l1', label: 'Planta alta con terraza', planImage: null, rooms: [{ id: 'r2', name: 'Estudio' }] }],
    tourData: { initialNodeId: 'n3', nodes: [{ id: 'n3', name: 'Living', imageUrl: '', note: 'Mirá el ventanal' }] },
    parkingSpots: [{ floorId: 'f2', label: 'C-12', polygon: [], floorLabel: 'Cocheras del fondo' }],
  } as Unit;
  const building = {
    id: 'b1', name: 'Torre Sol', totalFloors: 2,
    floors: [
      { id: 'f1', number: 3, label: 'Piso 3', planImage: '', unitDots: [] },
      { id: 'f2', number: -1, label: 'Cocheras del fondo', planImage: '', unitDots: [], floorKind: 'parking', floorKindDescription: 'Cocheras cubiertas' },
      { id: 'f3', number: 0, label: 'PB', planImage: '', unitDots: [] },
      { id: 'f4', number: 1, label: 'L', planImage: '', unitDots: [] },
    ],
    amenitiesTour: { initialNodeId: 'n2', nodes: [{ id: 'n2', name: 'Pileta', imageUrl: '', infoHotspots: [{ yaw: 0, pitch: 0, title: 'Solárium', description: 'Con reposeras' }] }] },
  } as Building;
  const amenity: Amenity = {
    id: 'a1', name: 'Pileta climatizada', description: 'Abierta todo el año', images: [], category: 'Aire libre',
    location: 'Piso 9 · terraza', specs: [{ key: 'SUPERFICIE', value: '240' }, { key: 'Horario', value: 'De 8 a 22' }],
  };
  return {
    id: 'p1', slug: 'torre-sol', name: 'Torre Sol', locales: ['es', 'en'],
    description: 'Un edificio frente al parque.', tagline: '',
    location: 'Palermo', masterplanImage: '', projectType: 'edificio', saleMode: 'venta',
    processGallery: [], beforeAfter: [{ label: 'Fachada restaurada', beforeImage: '', afterImage: '' }],
    collaborators: [{ handle: 'estudio-x', displayName: 'Estudio X', contribution: 'Dirección de obra' }],
    aerialSlides: [{ id: 's1', imageUrl: '', label: 'Vista desde el río', hotspots: [] }],
    buildings: [building], units: [unit], amenities: [amenity],
    pointsOfInterest: [{ id: 'poi1', name: 'Colegio San Martín', category: 'colegio', description: 'Bilingüe', distanceLabel: '5 min caminando' }],
    commonAreasTour: { initialNodeId: 'n1', nodes: [{ id: 'n1', name: 'Hall de entrada', imageUrl: '', linkHotspots: [{ yaw: 0, pitch: 0, targetNodeId: 'n1', label: 'Ir al jardín' }] }] },
    bimModels: [{ id: 'bim1', title: 'Modelo estructural', description: 'Estructura de hormigón' } as Project['bimModels'][number]],
    constructionProgress: {
      stages: [{ id: 'st1', label: 'Excavación' }],
      deliveryEstimate: 'Diciembre 2027',
      updates: [{ id: 'u1', date: '2026-10-01', title: 'Terminamos la losa', body: 'Ya está el piso 5.', images: [], view: 'Frente' }],
    },
    themeConfig: {
      faqItems: [{ question: '¿Aceptan permuta?', answer: 'Sí, a evaluar.' }],
      qualitiesItems: [{ category: 'Pisos', detail: 'Porcelanato' }],
      highlightsItems: [{ kicker: 'Ubicación', title: 'Frente al parque', detail: 'A metros del lago' }],
      paymentPlanItems: [{ label: 'Anticipo', value: '30%', note: 'Al firmar' }],
      paymentPlanNote: 'Cuotas en pesos',
      videoBlock: { url: 'https://x', title: 'El barrio', caption: 'Recorrido aéreo' },
    },
    ...over,
  };
}

import { describe, it, expect } from 'vitest';
import { parkingSpotsOnFloor, spotLabel, amenitiesPlacedIn, amenitiesWhereLabel, mainAmenityFloor, floorName, unitDotFor, unitForDot } from './floor-explorer';
import type { Amenity, Floor, Unit, UnitDot } from '@/types';

const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

const floor = (id: string, number: number, label = `Piso ${number}`): Floor => ({ id, number, label, planImage: '', unitDots: [] });
const unit = (id: string, parkingSpots?: Unit['parkingSpots']) => ({ id, name: id, parkingSpots }) as Unit;
const amenity = (id: string, floorId?: string, pin = true): Amenity =>
  ({ id, name: id, images: [], floorId, pin: pin ? { x: 1, y: 1 } : undefined });

describe('parkingSpotsOnFloor', () => {
  it('junta las cocheras de ese piso con su dueña, ordenadas por etiqueta', () => {
    const units = [
      unit('A1', [{ floorId: 'ss1', label: 'C-10', polygon: square }, { floorId: 'ss2', label: 'C-01', polygon: square }]),
      unit('A2', [{ floorId: 'ss1', label: 'C-2', polygon: square }]),
      unit('A3'),
    ];
    const spots = parkingSpotsOnFloor(units, 'ss1');
    expect(spots.map(s => s.key)).toEqual(['A2#0', 'A1#0']);
    expect(spots[0].center).toEqual({ x: 5, y: 5 });
  });

  it('ignora cocheras sin polígono dibujado', () => {
    expect(parkingSpotsOnFloor([unit('A1', [{ floorId: 'ss1', polygon: [] }])], 'ss1')).toEqual([]);
  });

  it('sin etiqueta, la cochera se nombra por su unidad', () => {
    expect(spotLabel({ unit: unit('B04'), spot: { floorId: 'ss1', polygon: square } })).toBe('Cochera B04');
  });
});

describe('amenities en la torre', () => {
  const floors = [floor('f5', 5), floor('f10', 10), floor('pb', 0, '')];
  const placed = amenitiesPlacedIn([
    amenity('Piscina', 'f10'), amenity('Cowork', 'f5'), amenity('SUM', 'f10'),
    amenity('Otra torre', 'x9'), amenity('Sin pin', 'f5', false), amenity('Sin piso'),
  ], floors);

  it('solo cuenta las ubicadas (con pin) en pisos de esta torre', () => {
    expect(placed.map(a => a.id)).toEqual(['Piscina', 'Cowork', 'SUM']);
  });

  it('arma el resumen por piso, de abajo hacia arriba', () => {
    expect(amenitiesWhereLabel(placed, floors)).toBe('Cowork en piso 5 · Piscina y SUM en piso 10');
    expect(amenitiesWhereLabel([amenity('Lobby', 'pb')], floors)).toBe('Lobby en Planta baja');
  });

  it('el piso principal de amenities es el que más tiene', () => {
    expect(mainAmenityFloor(placed, floors)?.id).toBe('f10');
    expect(mainAmenityFloor([], floors)).toBeUndefined();
  });
});

describe('en inglés', () => {
  it('nombres de piso y cochera en inglés; la etiqueta cargada queda igual', () => {
    expect(floorName({ number: 0, label: '' }, 'en')).toBe('Ground floor');
    expect(floorName({ number: 3, label: 'Piso 3' }, 'en')).toBe('Floor 3');
    expect(floorName({ number: 0, label: 'Planta baja' }, 'en')).toBe('Ground floor');
    expect(floorName({ number: 3, label: 'Piso 3' })).toBe('Piso 3');
    expect(floorName({ number: 4, label: '' }, 'en')).toBe('Floor 4');
    expect(floorName({ number: 4, label: 'Terraza' }, 'en')).toBe('Terraza');
    expect(spotLabel({ unit: unit('B04'), spot: { floorId: 'ss1', polygon: square } }, 'en')).toBe('Parking B04');
  });

  it('el resumen de amenities por piso', () => {
    const floors = [floor('f5', 5, ''), floor('f10', 10, '')];
    const placed = [amenity('Pool', 'f10'), amenity('Cowork', 'f5'), amenity('Gym', 'f10')];
    expect(amenitiesWhereLabel(placed, floors, 'en')).toBe('Cowork on floor 5 · Pool and Gym on floor 10');
    expect(amenitiesWhereLabel(placed, floors)).toBe('Cowork en piso 5 · Pool y Gym en piso 10');
  });
});

describe('pastillas y unidades por dbId', () => {
  const u = (id: string, dbId: string) => ({ id, dbId, name: id }) as Unit;
  const dot = (unitId: string, x: number) => ({ unitId, x, y: 0 }) as UnitDot;

  it('unitDotFor encuentra por dbId aunque otra unidad tenga el mismo código', () => {
    const a1 = u('Modelo A', 'uuid-1');
    const a2 = u('Modelo A', 'uuid-2');
    const dots = [dot('uuid-1', 10), dot('uuid-2', 90)];
    expect(unitDotFor(dots, a1)?.x).toBe(10);
    expect(unitDotFor(dots, a2)?.x).toBe(90);
  });

  it('unitDotFor cae al código en un piso real', () => {
    const dots = [dot('101', 10), dot('102', 20)];
    expect(unitDotFor(dots, u('102', 'uuid-9'))?.x).toBe(20);
    expect(unitDotFor(dots, u('999', 'uuid-8'))).toBeUndefined();
  });

  it('unitForDot con dos "Modelo A" devuelve la del dbId de la pastilla', () => {
    const units = [u('Modelo A', 'uuid-1'), u('Modelo A', 'uuid-2')];
    expect(unitForDot(units, dot('uuid-2', 0))?.dbId).toBe('uuid-2');
    expect(unitForDot(units, dot('Modelo A', 0))?.dbId).toBe('uuid-1');
    expect(unitForDot(units, dot('nada', 0))).toBeUndefined();
  });
});

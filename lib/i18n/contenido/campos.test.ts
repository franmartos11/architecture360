import { describe, it, expect } from 'vitest';
import { extraerTraducibles, extraerPlanes, huella, recorrerTraducibles } from './campos';
import type { Project } from '@/types';
import { proyectoDePrueba } from '@/lib/test-helpers/proyecto-traducible';
import type { FinancingPlan } from '@/lib/financing';

const claves = (p: Project) => extraerTraducibles(p).map(c => c.clave);

describe('extraerTraducibles', () => {
  it('extrae la descripción, la bajada y las novedades de obra con su clave', () => {
    const campos = extraerTraducibles(proyectoDePrueba({ tagline: 'Viví frente al parque' }));
    expect(campos).toContainEqual(expect.objectContaining({ clave: 'proyecto:description', texto: 'Un edificio frente al parque.', seccion: 'proyecto' }));
    expect(campos).toContainEqual(expect.objectContaining({ clave: 'proyecto:tagline', seccion: 'proyecto' }));
    expect(campos).toContainEqual(expect.objectContaining({ clave: 'obra:novedad:u1:title', texto: 'Terminamos la losa', seccion: 'obra' }));
    const k = campos.map(c => c.clave);
    expect(k).toEqual(expect.arrayContaining([
      'obra:entrega', 'obra:etapa:st1:label', 'obra:novedad:u1:body', 'obra:novedad:u1:view',
      'antesdespues:0:label', 'aerea:s1:label', 'colaborador:estudio-x:contribution',
      'poi:poi1:description', 'poi:poi1:distancia', 'bim:bim1:title', 'bim:bim1:description',
      'amenity:a1:name', 'amenity:a1:description', 'amenity:a1:location', 'amenity:a1:spec:0:key', 'amenity:a1:spec:1:value',
      'unidad:uuid-1:otrosAmbientes', 'unidad:uuid-1:ambiente:r1:name', 'unidad:uuid-1:ambiente:r1:notes',
      'unidad:uuid-1:nivel:l1:label', 'unidad:uuid-1:nivel:l1:ambiente:r2:name',
      'piso:f2:descripcion',
    ]));
  });

  it('extrae los bloques del sitio que carga la desarrolladora', () => {
    expect(claves(proyectoDePrueba())).toEqual(expect.arrayContaining([
      'sitio:faq:0:question', 'sitio:faq:0:answer', 'sitio:calidad:0:category', 'sitio:calidad:0:detail',
      'sitio:destacado:0:kicker', 'sitio:destacado:0:title', 'sitio:destacado:0:detail',
      'sitio:plan:0:label', 'sitio:plan:0:note', 'sitio:planNota', 'sitio:video:title', 'sitio:video:caption',
    ]));
  });

  it('no extrae nombres propios ni valores de catálogo', () => {
    const p = proyectoDePrueba();
    const textos = extraerTraducibles(p).map(c => c.texto);
    for (const nombre of ['Torre Sol', 'Palermo', 'DUET 106', 'A1', 'Colegio San Martín', 'C-12', 'Estudio X']) {
      expect(textos).not.toContain(nombre);
    }
    const k = claves(p);
    expect(k).not.toContain('amenity:a1:category');
    expect(k).not.toContain('piso:f1:label');
    expect(k).not.toContain('piso:f3:label');
    expect(k).not.toContain('piso:f4:label');
    expect(k).toContain('piso:f2:label');
    expect(claves(proyectoDePrueba({ amenities: [{ id: 'a2', name: 'Cava', images: [], category: 'Gourmet' }] }))).toContain('amenity:a2:category');
  });

  it('saltea textos vacíos o sin letras', () => {
    const k = claves(proyectoDePrueba());
    expect(k).not.toContain('proyecto:tagline');
    expect(k).not.toContain('amenity:a1:spec:0:value');
    expect(k).not.toContain('sitio:plan:0:value');
  });

  it('recorre los tres recorridos 360 con su prefijo', () => {
    const campos = extraerTraducibles(proyectoDePrueba());
    const k = campos.map(c => c.clave);
    expect(k).toEqual(expect.arrayContaining([
      'tour:proyecto:n1:name', 'tour:proyecto:n1:link:0:label',
      'tour:edificio:b1:n2:name', 'tour:edificio:b1:n2:info:0:title', 'tour:edificio:b1:n2:info:0:description',
      'tour:unidad:uuid-1:n3:name', 'tour:unidad:uuid-1:n3:note',
    ]));
    expect(campos.find(c => c.clave === 'tour:proyecto:n1:name')?.seccion).toBe('recorridos');
  });

  it('cada campo trae un contexto legible para el panel', () => {
    const c = extraerTraducibles(proyectoDePrueba()).find(x => x.clave === 'amenity:a1:description');
    expect(c?.contexto).toBe('Amenity · Pileta climatizada · Descripción');
    expect(c?.seccion).toBe('amenities');
  });

  it('poner escribe sobre el objeto recorrido', () => {
    const original = proyectoDePrueba();
    const clon = structuredClone(original);
    recorrerTraducibles(clon, (c, poner) => {
      if (c.clave === 'amenity:a1:description') poner('X');
      if (c.clave === 'tour:unidad:uuid-1:n3:note') poner('Y');
      if (c.clave === 'sitio:faq:0:answer') poner('Z');
    });
    expect(clon.amenities[0].description).toBe('X');
    expect(clon.units[0].tourData?.nodes[0].note).toBe('Y');
    expect(clon.themeConfig?.faqItems?.[0].answer).toBe('Z');
    expect(original.amenities[0].description).toBe('Abierta todo el año');
  });

  it('tolera datos viejos', () => {
    const viejo = proyectoDePrueba({
      constructionProgress: undefined,
      themeConfig: undefined,
      commonAreasTour: { initialNodeId: 'x', nodes: undefined } as unknown as Project['commonAreasTour'],
      units: [{ ...proyectoDePrueba().units[0], rooms: undefined, levels: [{ id: 'l', label: 'Arriba', planImage: null } as never] }],
      amenities: [{ id: 'a', name: 'Gym', images: [], specs: 'roto' as never }],
      beforeAfter: undefined as never,
    });
    expect(() => extraerTraducibles(viejo)).not.toThrow();
  });
});

describe('extraerPlanes', () => {
  it('nombre y nota de cada plan de pago', () => {
    const plan = { id: 'p1', name: 'Pozo 36 cuotas', note: 'Ajusta por CAC' } as FinancingPlan;
    const campos = extraerPlanes([plan, { id: 'p2', name: 'Contado' } as FinancingPlan]);
    expect(campos.map(c => c.clave)).toEqual(['plan:p1:name', 'plan:p1:note', 'plan:p2:name']);
    expect(campos[0].seccion).toBe('otros');
  });
});

describe('huella', () => {
  it('es estable, distingue un espacio y tiene 64 caracteres hex', () => {
    expect(huella('hola')).toBe(huella('hola'));
    expect(huella('hola')).not.toBe(huella('hola '));
    expect(huella('hola')).toMatch(/^[0-9a-f]{64}$/);
  });
});

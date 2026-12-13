// Textos de la ficha PDF de una unidad (lib/ficha). Claves con prefijo 'ficha.'.
// Son los de siempre: el castellano de la ficha no cambia.
export const ficha = {
  // Títulos de sección y avisos
  'ficha.datos': 'Datos',
  'ficha.comodidades': 'Comodidades',
  'ficha.ambientes': 'Ambientes',
  'ficha.otrasPlantas': 'Otras plantas',
  'ficha.galeria': 'Galería y vistas',
  'ficha.planes': 'Planes de pago',
  'ficha.amenities': 'Amenities',
  'ficha.entorno': 'Entorno y ubicación',
  'ficha.verMapa': 'Ver ubicación en Google Maps',
  'ficha.fichaProyecto': 'Ficha del proyecto',
  'ficha.consultaPrecio': 'Consultá el precio actual',
  'ficha.borrador': 'Vista previa · proyecto sin publicar',
  'ficha.legal': 'Precios, disponibilidad y planes sujetos a cambios sin previo aviso. Imágenes ilustrativas.',
  'ficha.precioConPlan': 'Precio con el plan',
  'ficha.generadaEl': 'Ficha generada el {fecha}',
  'ficha.documento': 'Ficha {unidad} — {proyecto}',

  // Datos de la unidad
  'ficha.spec.plantaBaja': 'Planta baja',
  'ficha.spec.piso': 'Piso {n}',
  'ficha.spec.superficie': 'Superficie {n} m²',
  'ficha.spec.areaTotal': 'Área total {n} m²',
  'ficha.spec.areaInterna': 'Área interna {n} m²',
  'ficha.spec.areaBalcones': 'Área balcones {n} m²',
  'ficha.spec.areaExterna': 'Área externa {n} m²',
  'ficha.spec.terreno': 'Terreno {n} m²',
  'ficha.spec.alturaTecho': 'Altura de techo {n} m',
  'ficha.spec.dormitorios_one': '{count} Dormitorio',
  'ficha.spec.dormitorios_other': '{count} Dormitorios',
  'ficha.spec.banos_one': '{count} Baño',
  'ficha.spec.banos_other': '{count} Baños',
  'ficha.spec.livings_one': '{count} Living',
  'ficha.spec.livings_other': '{count} Livings',
  'ficha.spec.cocinas_one': '{count} Cocina',
  'ficha.spec.cocinas_other': '{count} Cocinas',
  'ficha.spec.otrosAmbientes_one': '{count} ambiente más{detalle}',
  'ficha.spec.otrosAmbientes_other': '{count} ambientes más{detalle}',
  'ficha.spec.plantas': '{n} Plantas',
  'ficha.spec.orientacion': 'Orientación {o}',
  'ficha.spec.cuartoServicio': 'Cuarto de Servicio',
  'ficha.spec.expensas': 'Expensas {precio}/mes',
  'ficha.spec.cocherasAsignadas_one': 'Cochera asignada: {lista}',
  'ficha.spec.cocherasAsignadas_other': 'Cocheras asignadas: {lista}',

  // Precio y planes de pago
  'ficha.precioAl': 'Precio al {fecha}',
  'ficha.plan.contado': 'Pago contado {monto}',
  'ficha.plan.anticipo': 'Anticipo {monto}',
  'ficha.plan.cuotas_one': '{count} cuota de {monto}',
  'ficha.plan.cuotas_other': '{count} cuotas de {monto}',
  'ficha.plan.refuerzos': '{refuerzos} de {monto}',
  'ficha.plan.saldoPosesion': 'Saldo a la posesión {monto}',
  'ficha.plan.ajuste': 'Cuotas ajustables por {indice}',
  'ficha.plan.nota': 'Montos calculados al {fecha}. Las cuotas se ajustan según el índice indicado.',

  // Aviso junto al QR: solo promete lo que el sitio tiene
  'ficha.qr.3dRecorridoPrecio': 'Escaneá para ver la unidad en 3D, el recorrido 360° y el precio actualizado',
  'ficha.qr.3dRecorrido': 'Escaneá para ver la unidad en 3D y el recorrido 360°',
  'ficha.qr.onlinePrecio': 'Escaneá para ver la unidad online y el precio actualizado',
  'ficha.qr.online': 'Escaneá para ver la unidad online',

  // Entorno, galería y otras plantas
  'ficha.aPie': '{n} min a pie',
  'ficha.vistaDesde': 'Vista desde {piso} ({dir})',
  'ficha.planta3d': 'Planta 3D',
  'ficha.plantaAdicional': 'Planta adicional',

  // Proyecto académico
  'ficha.academico.institucion': 'Institución',
  'ficha.academico.carrera': 'Carrera',
  'ficha.academico.anio': 'Año',
  'ficha.academico.tutor': 'Docente / Tutor',
  'ficha.academico.equipo': 'Equipo',
  'ficha.academico.creditos': 'Créditos',
} as const;

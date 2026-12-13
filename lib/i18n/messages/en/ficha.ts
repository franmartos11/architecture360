import type { ficha as es } from '../es/ficha';

export const ficha: Record<keyof typeof es, string> = {
  // Títulos de sección y avisos
  'ficha.datos': 'Details',
  'ficha.comodidades': 'Features',
  'ficha.ambientes': 'Rooms',
  'ficha.otrasPlantas': 'Additional floors',
  'ficha.galeria': 'Gallery & views',
  'ficha.planes': 'Payment plans',
  'ficha.amenities': 'Amenities',
  'ficha.entorno': 'Surroundings & location',
  'ficha.verMapa': 'View on Google Maps',
  'ficha.fichaProyecto': 'Project sheet',
  'ficha.consultaPrecio': 'Ask for the current price',
  'ficha.borrador': 'Preview · unpublished project',
  'ficha.legal': 'Prices, availability and plans subject to change without notice. Images are for illustration only.',
  'ficha.precioConPlan': 'Price with this plan',
  'ficha.generadaEl': 'Sheet generated on {fecha}',
  'ficha.documento': 'Fact sheet {unidad} — {proyecto}',

  // Datos de la unidad
  'ficha.spec.plantaBaja': 'Ground floor',
  'ficha.spec.piso': 'Floor {n}',
  'ficha.spec.superficie': 'Lot area {n} m²',
  'ficha.spec.areaTotal': 'Total area {n} m²',
  'ficha.spec.areaInterna': 'Interior area {n} m²',
  'ficha.spec.areaBalcones': 'Balcony area {n} m²',
  'ficha.spec.areaExterna': 'Outdoor area {n} m²',
  'ficha.spec.terreno': 'Lot size {n} m²',
  'ficha.spec.alturaTecho': 'Ceiling height {n} m',
  'ficha.spec.dormitorios_one': '{count} Bedroom',
  'ficha.spec.dormitorios_other': '{count} Bedrooms',
  'ficha.spec.banos_one': '{count} Bathroom',
  'ficha.spec.banos_other': '{count} Bathrooms',
  'ficha.spec.livings_one': '{count} Living room',
  'ficha.spec.livings_other': '{count} Living rooms',
  'ficha.spec.cocinas_one': '{count} Kitchen',
  'ficha.spec.cocinas_other': '{count} Kitchens',
  'ficha.spec.otrosAmbientes_one': '{count} more room{detalle}',
  'ficha.spec.otrosAmbientes_other': '{count} more rooms{detalle}',
  'ficha.spec.plantas': '{n} Levels',
  'ficha.spec.orientacion': 'Facing {o}',
  'ficha.spec.cuartoServicio': 'Service room',
  'ficha.spec.expensas': 'HOA {precio}/mo',
  'ficha.spec.cocherasAsignadas_one': 'Assigned parking space: {lista}',
  'ficha.spec.cocherasAsignadas_other': 'Assigned parking spaces: {lista}',

  // Precio y planes de pago
  'ficha.precioAl': 'Price as of {fecha}',
  'ficha.plan.contado': 'Full payment {monto}',
  'ficha.plan.anticipo': 'Down payment {monto}',
  'ficha.plan.cuotas_one': '{count} installment of {monto}',
  'ficha.plan.cuotas_other': '{count} installments of {monto}',
  'ficha.plan.refuerzos': '{refuerzos} of {monto}',
  'ficha.plan.saldoPosesion': 'Balance on delivery {monto}',
  'ficha.plan.ajuste': 'Installments adjusted by {indice}',
  'ficha.plan.nota': 'Amounts calculated as of {fecha}. Installments are adjusted by the index shown.',

  // Aviso junto al QR
  'ficha.qr.3dRecorridoPrecio': 'Scan to see the unit in 3D, the 360° tour and the current price',
  'ficha.qr.3dRecorrido': 'Scan to see the unit in 3D and the 360° tour',
  'ficha.qr.onlinePrecio': 'Scan to see the unit online and the current price',
  'ficha.qr.online': 'Scan to see the unit online',

  // Entorno, galería y otras plantas
  'ficha.aPie': '{n} min walk',
  'ficha.vistaDesde': 'View from {piso} ({dir})',
  'ficha.planta3d': '3D plan',
  'ficha.plantaAdicional': 'Additional floor',

  // Proyecto académico
  'ficha.academico.institucion': 'Institution',
  'ficha.academico.carrera': 'Program',
  'ficha.academico.anio': 'Year',
  'ficha.academico.tutor': 'Professor / Tutor',
  'ficha.academico.equipo': 'Team',
  'ficha.academico.creditos': 'Credits',
};

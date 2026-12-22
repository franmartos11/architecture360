// Textos compartidos: barra, plurales comunes, chat. Ver lib/i18n/messages/es.ts.
export const comun = {
  // Barra y menú
  'nav.unidades': 'Unidades',
  'nav.proyecto': 'Proyecto',
  'nav.amenities': 'Amenities',
  'nav.ubicacion': 'Ubicación',
  'nav.fachada': 'Fachada',
  'nav.recorrido360': 'Recorrido 360',
  'nav.plantas': 'Plantas',
  'nav.explorar3d': 'Explorar 360',
  'nav.espaciosComunes_one': '{count} espacio común',
  'nav.espaciosComunes_other': '{count} espacios comunes',

  // Plurales compartidos
  'unidades.disponibles_one': '{count} disponible',
  'unidades.disponibles_other': '{count} disponibles',

  // Simulador de cuotas (los tres: Cotizador, modal de la ficha y celular)
  'simulador.anticipo': 'Anticipo',
  'simulador.anticipoAria': 'Anticipo ({moneda})',
  'simulador.minimo': 'Mínimo {monto}',
  'simulador.bajoMinimo': 'El anticipo mínimo es {monto}.',
  'simulador.cuotas': 'Cantidad de cuotas',
  'simulador.nCuotas_one': '{count} cuota',
  'simulador.nCuotas_other': '{count} cuotas',
  'simulador.tasa': '{tipo} {pct}',
  'simulador.TNA': 'TNA',
  'simulador.TEA': 'TEA',
  'simulador.sinFinanciar': 'Con ese anticipo pagás el total: no queda nada para financiar.',

  'comun.linkCopiado': 'Link copiado al portapapeles',

  // Chat del sitio
  'chat.saludoConNombre': '¡Hola! Soy {nombre}, el asistente virtual del proyecto. ¿En qué te puedo ayudar?',
} as const;

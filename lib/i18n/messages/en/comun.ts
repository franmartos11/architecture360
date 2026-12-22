import type { comun as es } from '../es/comun';

export const comun: Record<keyof typeof es, string> = {
  'nav.unidades': 'Units',
  'nav.proyecto': 'Project',
  'nav.amenities': 'Amenities',
  'nav.ubicacion': 'Location',
  'nav.fachada': 'Facade',
  'nav.recorrido360': '360 Tour',
  'nav.plantas': 'Floor plans',
  'nav.explorar3d': 'Explore 360',
  'nav.espaciosComunes_one': '{count} shared space',
  'nav.espaciosComunes_other': '{count} shared spaces',

  'unidades.disponibles_one': '{count} available',
  'unidades.disponibles_other': '{count} available',

  'simulador.anticipo': 'Down payment',
  'simulador.anticipoAria': 'Down payment ({moneda})',
  'simulador.minimo': 'Minimum {monto}',
  'simulador.bajoMinimo': 'The minimum down payment is {monto}.',
  'simulador.cuotas': 'Number of installments',
  'simulador.nCuotas_one': '{count} installment',
  'simulador.nCuotas_other': '{count} installments',
  'simulador.tasa': '{tipo} {pct}',
  'simulador.TNA': 'Nominal annual rate',
  'simulador.TEA': 'Effective annual rate',
  'simulador.sinFinanciar': 'That down payment covers the full price: nothing left to finance.',

  'comun.linkCopiado': 'Link copied to clipboard',

  'chat.saludoConNombre': "Hi! I'm {nombre}, the project's virtual assistant. How can I help you?",
};

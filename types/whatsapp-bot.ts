// Filas crudas (snake_case) de las tablas del bot de WhatsApp
// (ver la sección "WhatsApp bot por proyecto" de supabase/schema.sql).

export type WaEstadoBot = 'desconectado' | 'esperando_qr' | 'conectado' | 'error';
export type WaPedido = 'conectar' | 'desconectar' | 'reiniciar';
export type WaModo = 'bot' | 'humano';
export type WaAutor = 'cliente' | 'bot' | 'vendedor' | 'telefono';
export type WaTipo = 'texto' | 'imagen' | 'audio' | 'documento' | 'otro';
export type WaOrigen = 'bot' | 'vendedor' | 'aviso';
export type WaEstadoSalida = 'pendiente' | 'enviando' | 'enviado' | 'error';
export type WaDireccion = 'entrante' | 'saliente';
export type WaCanal = 'whatsapp' | 'web';

export interface WaBot {
  id: string;
  project_id: string;
  estado: WaEstadoBot;
  numero: string | null;
  qr: string | null;
  qr_at: string | null;
  vinculado_at: string | null;
  heartbeat_at: string | null;
  puente_host: string | null;
  puente_hasta: string | null;
  host_permitido: string | null;
  ultimo_error: string | null;
  pedido: WaPedido | null;
  pedido_at: string | null;
  activo: boolean;
  nombre_bot: string | null;
  vendedor_nombre: string | null;
  vendedor_whatsapp: string | null;
  vendedor_user_id: string | null;
  conocimiento: string | null;
  criterio_aviso: string | null;
  /** Chat en el sitio público del proyecto (independiente del WhatsApp). Opcional: bases sin migrar. */
  chat_web?: boolean;
  /** Bot de Atrium que verifica los códigos de la prueba de 30 días. Opcional: bases sin migrar. */
  verifica_pruebas?: boolean;
  /** Seguimiento automático (ver lib/whatsapp-bot/seguimiento.ts). Opcionales: bases sin migrar. */
  seguimiento_activo?: boolean;
  seguimiento_horas?: number;
  /** Agenda de visitas (jsonb; ver normalizarConfigVisitas). */
  visitas?: unknown;
  mensajes_hoy: number;
  mensajes_hoy_fecha: string | null;
  created_at: string;
  updated_at: string;
}

export interface WaConversacion {
  id: string;
  bot_id: string;
  project_id: string;
  /** null en las charlas del chat web (el teléfono que deja el comprador va al lead). */
  contacto_numero: string | null;
  /** 'web' = chat del sitio: el puente de WhatsApp no las toca. Opcional: bases sin migrar. */
  canal?: WaCanal;
  /** Secreto de una charla web; solo lo tiene el navegador que la empezó. */
  web_token?: string | null;
  contacto_wid: string | null;
  contacto_nombre: string | null;
  creada_post_vinculo: boolean;
  modo: WaModo;
  humano_hasta: string | null;
  avisado_at: string | null;
  lead_id: string | null;
  resumen: string | null;
  ultimo_mensaje: string | null;
  ultimo_mensaje_at: string | null;
  ultimo_entrante_at: string | null;
  no_leidos: number;
  ia_pausada_motivo: string | null;
  /** enviado_at del último mensaje del cliente que ya evaluó un turno de la IA. */
  ia_visto_hasta: string | null;
  /** Cuándo se evaluó (y quizás mandó) el último seguimiento automático. */
  seguimiento_at?: string | null;
  created_at: string;
}

export interface WaMensaje {
  id: string;
  conversacion_id: string;
  wa_id: string | null;
  direccion: WaDireccion;
  autor: WaAutor;
  tipo: WaTipo;
  cuerpo: string | null;
  media_path: string | null;
  enviado_at: string;
  ack: number | null;
  created_at: string;
  /** Orden lógico en el historial; null = enviado_at. */
  orden_at: string | null;
  /** wa_salida que lo originó (null = entrante o escrito desde el teléfono). */
  salida_id: string | null;
  /** Texto de un audio del cliente (servicio de transcripción); null = sin transcribir. */
  transcripcion?: string | null;
}

export interface WaSalida {
  id: string;
  bot_id: string;
  conversacion_id: string | null;
  destino: string;
  cuerpo: string | null;
  adjunto_url: string | null;
  origen: WaOrigen;
  autor_id: string | null;
  estado: WaEstadoSalida;
  intentos: number;
  proximo_intento_at: string | null;
  tomado_at: string | null;
  error: string | null;
  wa_id: string | null;
  created_at: string;
  enviado_at: string | null;
  /** Se copia a wa_mensajes.orden_at al registrar el envío. */
  orden_at: string | null;
}

export type WaEstadoPregunta = 'pendiente' | 'respondida' | 'descartada';

/** Pregunta que el bot no supo responder, agrupada por tema (tabla wa_preguntas). */
export interface WaPregunta {
  id: string;
  project_id: string;
  tema: string;
  tema_clave: string;
  /** La última forma en que la hizo un cliente. */
  pregunta: string;
  veces: number;
  estado: WaEstadoPregunta;
  respuesta: string | null;
  conversacion_id: string | null;
  created_at: string;
  ultima_at: string;
  respondida_at: string | null;
}

export type WaEstadoVisita = 'agendada' | 'confirmada' | 'cancelada' | 'realizada' | 'no_vino';

/** Visita al proyecto agendada por el bot (tabla wa_visitas). */
export interface WaVisita {
  id: string;
  project_id: string;
  bot_id: string | null;
  conversacion_id: string | null;
  lead_id: string | null;
  inicio: string;
  fin: string;
  nombre: string | null;
  telefono: string | null;
  notas: string | null;
  estado: WaEstadoVisita;
  created_at: string;
}

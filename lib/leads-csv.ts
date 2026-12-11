import { LEAD_STAGE_LABEL_ONE, type LeadStage } from '@/lib/company-dashboard';
import { leadChannelLabel } from '@/lib/analytics/channels';
import { TEMPERATURA_LABEL } from '@/lib/whatsapp-bot/calificacion';
import { toCsv } from '@/lib/csv';
import type { Lead } from '@/types';

// Las filas del CSV de leads de un proyecto ("Exportar CSV" del tablero). Puro:
// lo arma la ruta /api/admin/leads/exportar con todos los leads, no solo los cargados.

export const LEADS_CSV_HEADER = ['Nombre', 'Email', 'Teléfono', 'Unidad', 'Medio', 'Origen', 'Canal', 'Estado', 'Interés', 'Mensaje', 'Fecha'];

export function leadsCsv(leads: Lead[], channels: { slug: string; name: string }[]): string {
  const rows = leads.map((l) => [
    l.name ?? '', l.email ?? '', l.phone ?? '', l.unit_name ?? '', l.method ?? '', l.source ?? '',
    leadChannelLabel(l.ref, channels) ?? '',
    LEAD_STAGE_LABEL_ONE[l.status as LeadStage] ?? l.status,
    l.calificacion ? TEMPERATURA_LABEL[l.calificacion.temperatura] : '',
    l.message ?? '',
    new Date(l.created_at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }),
  ]);
  // Con BOM: así Excel abre bien las tildes.
  return `﻿${toCsv([LEADS_CSV_HEADER, ...rows])}`;
}

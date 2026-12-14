import type { Unit } from '@/types';
import type { T } from '@/lib/i18n/t';
import { unitAgreement, type ProjectTypeConfig } from '@/lib/project-types';
import { z } from 'zod';

// Botón de consulta del sitio: formulario o WhatsApp directo, al número del
// bot o a uno cargado a mano. Spec: docs/superpowers/specs/2026-12-02-boton-consulta-whatsapp-design.md

export type ContactoModo = 'formulario' | 'whatsapp';
export type ContactoOrigen = 'bot' | 'manual';

/** Lo que el sitio necesita: qué hacen los botones y el número efectivo (o null). */
export interface ProjectContacto {
  modo: ContactoModo;
  whatsapp: string | null;
}

export const CONTACTO_POR_DEFECTO: ProjectContacto = { modo: 'formulario', whatsapp: null };

/** Correo de avisos de consultas del proyecto: sin espacios y en minúsculas. Vacío o inválido → null. */
export function normalizarEmailAvisos(input: string | null | undefined): string | null {
  const email = input?.trim().toLowerCase();
  return email && email.length <= 254 && z.email().safeParse(email).success ? email : null;
}

/** Solo dígitos, con código de país, entre 8 y 15. Con letras o fuera de rango → null. */
export function normalizarWhatsapp(input: string | null | undefined): string | null {
  if (!input) return null;
  if (/[a-z]/i.test(input)) return null;
  const digits = input.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

/**
 * Número efectivo según el origen elegido. Si el modo es WhatsApp y no hay
 * número (bot desconectado, vista previa sin bot, campo vacío), los botones
 * vuelven al formulario: nunca quedan sin hacer nada.
 */
export function resolverContacto(
  row: { contacto_modo?: string | null; contacto_whatsapp_origen?: string | null; contacto_whatsapp_manual?: string | null },
  botDigits: string,
): ProjectContacto {
  const whatsapp = row.contacto_whatsapp_origen === 'manual'
    ? normalizarWhatsapp(row.contacto_whatsapp_manual)
    : normalizarWhatsapp(botDigits);
  const modo: ContactoModo = row.contacto_modo === 'whatsapp' && whatsapp ? 'whatsapp' : 'formulario';
  return { modo, whatsapp };
}

/**
 * Mensaje precargado de una consulta. Un lote no tiene modelo ni piso — y sin
 * programa de ambientes tampoco hay garantía de modelName en una casa, así
 * que ninguno de los dos se asume presente.
 */
export function mensajeConsulta({ unit, initialMessage, typeConfig, t }: {
  unit: Unit | null;
  initialMessage?: string;
  typeConfig: ProjectTypeConfig;
  t: T;
}): string {
  if (initialMessage) return initialMessage;
  if (!unit) return t('sitio.lead.msgProyecto');
  const { hasFloorStep, unitIsLand } = typeConfig;
  return t('sitio.lead.msgUnidad', {
    el: unitAgreement(typeConfig).el,
    unidad: typeConfig.unitLabel.toLowerCase(),
    nombre: unit.name,
    modelo: !unitIsLand && unit.modelName ? ` (${unit.modelName})` : '',
    piso: hasFloorStep ? t('sitio.lead.msgPiso', { piso: unit.floor }) : '',
  });
}

export function urlWhatsapp(numero: string, texto: string): string {
  return `https://wa.me/${numero.replace(/\D/g, '')}?text=${encodeURIComponent(texto)}`;
}

/**
 * Abre WhatsApp en una pestaña nueva; si el navegador la bloquea (popup
 * bloqueado, navegador dentro de una app), va en la misma pestaña: el botón
 * nunca queda sin hacer nada.
 */
export function abrirWhatsapp(
  url: string,
  win: { open: (url: string, target: string) => unknown; location: { href: string } } = window,
): void {
  if (!win.open(url, '_blank')) win.location.href = url;
}

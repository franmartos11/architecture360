import { z } from 'zod';

/** Cuántos mails se pueden invitar de una vez. */
export const MAX_INVITES = 10;

export type InviteEstado = 'invitada' | 'ya_miembro' | 'ya_invitada' | 'limite' | 'error';
export interface InviteResult { email: string; estado: InviteEstado }

const isEmail = (s: string) => z.email().max(254).safeParse(s).success;

/**
 * Separa lo que se pegó en el campo de invitar (comas, punto y coma, espacios
 * o renglones; también "Nombre <mail>") en mails válidos —en minúsculas, sin
 * repetir— y lo que no parece un mail.
 */
export function parseInviteEmails(text: string): { validos: string[]; invalidos: string[] } {
  const validos: string[] = [];
  const invalidos: string[] = [];
  // Primero los nombres entre comillas (pueden tener comas), después "Nombre <mail>" → mail.
  const sinNombres = text.replace(/"[^"]*"/g, ' ').replace(/[^,;\n<>]*<([^>]*)>/g, ' $1 ');
  for (const raw of sinNombres.split(/[\s,;]+/)) {
    const t = raw.trim().replace(/^[<(\["']+|[>)\]"'.]+$/g, '').toLowerCase();
    if (!t) continue;
    if (isEmail(t)) { if (!validos.includes(t)) validos.push(t); }
    else if (!invalidos.includes(raw.trim())) invalidos.push(raw.trim());
  }
  return { validos, invalidos };
}

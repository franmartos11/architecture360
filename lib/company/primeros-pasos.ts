// Prueba de 30 días: la lista de "Primeros pasos" que ven las empresas nuevas
// arriba de Proyectos y Tablero. Cada paso se tilda solo, con datos de la empresa.
// Spec: docs/superpowers/specs/2026-12-12-prueba-30-dias-design.md (§6)
import type { CompanyStatus } from '@/lib/company-roles';

/** Las empresas creadas antes de este día no ven la lista (ajustarla al día real del deploy). */
export const ONBOARDING_SINCE = '2026-12-12';

export type PasoKey = 'proyecto' | 'obligatorio' | 'publicar' | 'chat' | 'equipo';
export interface Paso { key: PasoKey; label: string; done: boolean; href: string }
export interface PrimerosPasos { pasos: Paso[] }

export interface PrimerosPasosInput {
  createdAt: string;
  hiddenAt: string | null;
  status: CompanyStatus;
  /** readiness: cumple lo mínimo para publicar (lib/publish-readiness.ts). */
  projects: { published: boolean; readiness: boolean }[];
  /** Algún proyecto tiene "Chat en el sitio" prendido. */
  chatOn: boolean;
  /** Algún proyecto tiene el bot conectado a WhatsApp. */
  botConnected: boolean;
  members: number;
  invitations: number;
}

/**
 * null = no se muestra: empresa anterior al corte, lista oculta o todo hecho.
 * El paso "equipo" es opcional: no cuenta para "todo hecho".
 */
export function primerosPasos(input: PrimerosPasosInput): PrimerosPasos | null {
  if (input.createdAt < ONBOARDING_SINCE || input.hiddenAt) return null;

  const { projects } = input;
  const approved = input.status === 'approved';
  const publicado = projects.some((p) => p.published);

  const pasos: Paso[] = [
    { key: 'proyecto', label: 'Creá tu primer proyecto', done: projects.length > 0, href: '/admin/proyectos' },
    // No se puede publicar sin lo mínimo: un proyecto publicado ya lo cumple.
    { key: 'obligatorio', label: 'Cargá lo mínimo para publicar', done: publicado || projects.some((p) => p.readiness), href: '/admin/sitio' },
    { key: 'publicar', label: 'Publicá el sitio', done: publicado, href: '/admin/sitio' },
    {
      key: 'chat',
      label: approved ? 'Prendé el chat o conectá el WhatsApp del bot' : 'Prendé el chat del sitio',
      done: input.chatOn || (approved && input.botConnected),
      href: '/admin/leads',
    },
    { key: 'equipo', label: 'Invitá a tu equipo', done: input.members > 1 || input.invitations > 0, href: '/admin/empresa' },
  ];

  if (pasos.every((p) => p.key === 'equipo' || p.done)) return null;
  return { pasos };
}

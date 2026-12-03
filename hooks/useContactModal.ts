'use client';

import { useState, useCallback } from 'react';
import type { Unit } from '@/types';
import { useProjectContacto } from '@/lib/project-contacto-context';
import { useProjectTypeConfig } from '@/lib/project-type-context';
import { useT } from '@/lib/i18n/client';
import { useTrack } from '@/components/analytics/SiteTracker';
import { abrirWhatsapp, mensajeConsulta, urlWhatsapp } from '@/lib/contacto';

export type ContactMethod = 'email' | 'whatsapp' | 'phone';

export interface ContactOptions {
  /** Unidad por la que se consulta (arma el mensaje con su nombre y piso). */
  unit?: Unit | null;
  /** Mensaje ya armado (ej. la cuota de la calculadora); manda sobre el de la unidad. */
  message?: string;
}

// Estado del modal de "Solicitar información" (email/teléfono/WhatsApp) —
// usado tanto en el visor de unidad como en el plano de piso. Si el proyecto
// eligió WhatsApp directo, open() abre wa.me en el mismo clic (fuera del
// gesto, Safari lo bloquea como popup) en vez del modal; los botones
// explícitos de Email y Teléfono siguen abriendo el formulario.
export function useContactModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [method, setMethod] = useState<ContactMethod>('email');
  const contacto = useProjectContacto();
  const typeConfig = useProjectTypeConfig();
  const t = useT();
  const track = useTrack();

  const open = useCallback((m?: ContactMethod, opts?: ContactOptions) => {
    if (contacto.modo === 'whatsapp' && contacto.whatsapp && m !== 'email' && m !== 'phone') {
      const unit = opts?.unit ?? null;
      track('whatsapp', { unitId: unit?.dbId || undefined });
      abrirWhatsapp(urlWhatsapp(contacto.whatsapp, mensajeConsulta({ unit, initialMessage: opts?.message, typeConfig, t })));
      return;
    }
    setMethod(m ?? 'email');
    setIsOpen(true);
  }, [contacto, typeConfig, t, track]);
  const close = useCallback(() => setIsOpen(false), []);

  return { isOpen, method, open, close };
}

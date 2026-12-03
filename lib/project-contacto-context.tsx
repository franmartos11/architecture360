'use client';

import { createContext, useContext } from 'react';
import { CONTACTO_POR_DEFECTO, type ProjectContacto } from '@/lib/contacto';

// Botón de consulta del proyecto: si los "Consultar" abren el formulario o
// WhatsApp directo, y el número efectivo (bot o manual). Se provee una vez
// en el layout público. El número del bot solo (brief, ficha) sigue en
// ProjectWhatsappProvider.
const ProjectContactoContext = createContext<ProjectContacto>(CONTACTO_POR_DEFECTO);

export function ProjectContactoProvider({
  contacto,
  children,
}: {
  contacto?: ProjectContacto | null;
  children: React.ReactNode;
}) {
  return (
    <ProjectContactoContext.Provider value={contacto ?? CONTACTO_POR_DEFECTO}>
      {children}
    </ProjectContactoContext.Provider>
  );
}

export function useProjectContacto(): ProjectContacto {
  return useContext(ProjectContactoContext);
}

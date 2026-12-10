// Interruptores de funciones. Lo apagado no se borra: queda el código y las tablas.
export const FEATURES = {
  // Miembros por proyecto y transferencias: reemplazados por miembros de empresa.
  perProjectMembers: false,
  // Red social (feed, mensajes, seguir, notificaciones, directorio). El
  // portfolio público y su editor siguen andando. Ver lib/social-routes.ts.
  social: false,
} as const;

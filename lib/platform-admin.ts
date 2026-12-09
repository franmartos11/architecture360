// Admin global de la plataforma (panel de empresas). Comparación en minúsculas.
export const PLATFORM_ADMIN_EMAILS: readonly string[] = ['franmartos11@gmail.com'];

export function isPlatformAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return PLATFORM_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

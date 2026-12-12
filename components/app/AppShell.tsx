'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { Home, Bell, MessageCircle, User, ChevronDown, LogOut, Shield, ArrowLeft } from 'lucide-react';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import { createClient } from '@/lib/supabase/client';
import { FEATURES } from '@/lib/features';
import Popover, { MenuItem } from '@/components/ui/Popover';
import NavSearch from '@/components/social/NavSearch';
import NotificationsPanel from '@/components/app/NotificationsPanel';
import { useUnreadNotificationsCount } from '@/hooks/useUnreadNotificationsCount';
import { useUnreadMessagesCount } from '@/hooks/useUnreadMessagesCount';
import { navVariant } from '@/lib/admin-nav';

interface AppShellProps {
  userEmail: string | null;
  profileHandle: string | null;
  avatarImage: string | null;
  companyName: string | null;
  isPlatformAdmin: boolean;
  /** Administrador o gestor de una empresa aprobada: ve el Tablero. */
  canSeeDashboard?: boolean;
  /** Empresa propia del admin: texto del botón "← empresa" en Plataforma. */
  ownCompanyName?: string | null;
}

const ITEM_LINK = 'flex items-center gap-2.5 px-3 py-2.5 min-h-[40px] rounded-lg text-sm text-gray-900 hover:bg-gray-100 focus-visible:outline-none focus-visible:bg-gray-100 transition-colors';

function initialsOf(text: string): string {
  const parts = text.replace(/@.*$/, '').split(/[\s._-]+/).filter(Boolean);
  const out = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2);
  return out.toUpperCase();
}

// Definido a nivel de módulo para no remontar el subárbol en cada render.
function AvatarCircle({ avatarImage, label, size = 30, light = false }: { avatarImage: string | null; label: string; size?: number; light?: boolean }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size }} className={`relative rounded-full overflow-hidden shrink-0 ${light ? 'bg-gray-100 text-gray-800' : 'bg-white/10 text-white'} inline-flex items-center justify-center text-xs font-semibold`}>
      {avatarImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarImage} alt="" className="w-full h-full object-cover" />
      ) : (
        initialsOf(label)
      )}
    </span>
  );
}

// Barra única de la cuenta: clara para la empresa (y el portfolio), oscura
// para Plataforma. Montada una vez por grupo de rutas logueadas — ver
// app/(social)/layout.tsx y app/admin/(authenticated)/layout.tsx. Las
// secciones de empresa y Plataforma viven en el menú lateral (SideNav).
export default function AppShell({
  userEmail, profileHandle, avatarImage, companyName, isPlatformAdmin, canSeeDashboard = false, ownCompanyName = null,
}: AppShellProps) {
  const pathname = usePathname() ?? '';
  const loggedIn = !!userEmail;
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  // Con la red social apagada (lib/features.ts) no se consultan no leídos.
  const social = FEATURES.social;
  const { count: unreadCount, clear: clearUnread } = useUnreadNotificationsCount(loggedIn && social);
  const unreadMessages = useUnreadMessagesCount(loggedIn && social);

  const handleSignOut = async () => {
    await createClient().auth.signOut();
    window.location.href = '/';
  };

  const profileHref = profileHandle ? `/portfolio/${profileHandle}` : '/admin/portfolio';
  const platform = loggedIn && isPlatformAdmin && navVariant(pathname) === 'platform';
  const homeHref = canSeeDashboard ? '/admin/tablero' : '/admin/proyectos';
  const logoHref = platform ? '/admin/plataforma' : social ? '/feed' : loggedIn ? (companyName !== null ? homeHref : '/admin/proyectos') : '/';

  const ghostBtn = 'border border-white/15 text-white/70 hover:text-white hover:bg-white/5';
  const brandName = companyName ?? '';
  const accountLabel = profileHandle ?? userEmail ?? '';

  return (
    <header className={`sticky top-0 z-40 border-b bg-trevo-dark border-white/10`}>
      <div className="max-w-[1240px] mx-auto px-4 sm:px-6 h-14 flex items-center gap-4 sm:gap-7">
        <Link href={logoHref} className="flex items-center gap-2.5 shrink-0 min-w-0">
          <span aria-hidden="true" className="w-7 h-7 rounded-[7px] bg-gradient-to-br from-brand-500 to-brand-700 text-white flex items-center justify-center font-bold text-[13px] shrink-0">
            {platform || !brandName ? 'A' : brandName.charAt(0).toUpperCase()}
          </span>
          {platform ? (
            <span className="flex items-center gap-1.5 text-sm font-semibold text-white">
              <Shield className="w-[15px] h-[15px]" aria-hidden />
              Plataforma
            </span>
          ) : brandName ? (
            <span className="hidden sm:inline text-sm font-semibold text-white truncate max-w-[200px]">{brandName}</span>
          ) : null}
        </Link>

        <div className="flex items-center gap-2.5 ml-auto">
          {social && <NavSearch />}
          {social && (
            <Link href="/feed" className="hidden sm:inline-flex p-2 rounded-lg text-white/60 hover:text-white" title="Feed" aria-label="Feed">
              <Home className="w-5 h-5" />
            </Link>
          )}

          {loggedIn ? (
            <>
              {social && (
                <>
                  <Link
                    href="/mensajes"
                    className="relative p-2 rounded-lg text-white/60 hover:text-white"
                    title="Mensajes"
                    aria-label={unreadMessages > 0 ? `Mensajes (${unreadMessages} sin leer)` : 'Mensajes'}
                  >
                    <MessageCircle className="w-5 h-5" />
                    {unreadMessages > 0 && (
                      <span className="absolute top-0.5 right-0.5 min-w-[1rem] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                        {unreadMessages > 9 ? '9+' : unreadMessages}
                      </span>
                    )}
                  </Link>
                  <div className="relative">
                    <button
                      onClick={() => setBellOpen(o => !o)}
                      className="relative p-2 rounded-lg text-white/60 hover:text-white"
                      aria-label={unreadCount > 0 ? `Notificaciones (${unreadCount} sin leer)` : 'Notificaciones'}
                      aria-expanded={bellOpen}
                      aria-haspopup="dialog"
                    >
                      <Bell className="w-5 h-5" />
                      {unreadCount > 0 && (
                        <span className="absolute top-0.5 right-0.5 min-w-[1rem] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                          {unreadCount > 9 ? '9+' : unreadCount}
                        </span>
                      )}
                    </button>
                    <Popover open={bellOpen} onClose={() => setBellOpen(false)} role="dialog" ariaLabel="Notificaciones" className="!py-0 !mt-1.5 max-w-[calc(100vw-2rem)] overflow-hidden border-trevo-dark/10">
                      <NotificationsPanel onRead={clearUnread} />
                    </Popover>
                  </div>
                </>
              )}

              {platform && ownCompanyName && (
                <Link href={homeHref} className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] max-sm:min-h-[44px] max-sm:min-w-[44px] px-2.5 rounded-lg text-[13px] font-medium ${ghostBtn}`}>
                  <ArrowLeft className="w-[15px] h-[15px]" aria-hidden />
                  <span className="max-w-[140px] truncate">{ownCompanyName}</span>
                </Link>
              )}
              {isPlatformAdmin && !platform && (
                <Link href="/admin/plataforma" className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] max-sm:min-h-[44px] max-sm:min-w-[44px] px-2.5 rounded-lg text-[13px] font-medium ${ghostBtn}`}>
                  <Shield className="w-[15px] h-[15px]" aria-hidden />
                  <span className="hidden sm:inline">Plataforma</span>
                  <span className="sm:hidden sr-only">Plataforma</span>
                </Link>
              )}

              <div className="relative">
                <button
                  onClick={() => setMenuOpen(o => !o)}
                  className={`flex items-center gap-1 p-1 rounded-full min-h-[40px] max-sm:min-h-[44px] max-sm:min-w-[44px] justify-center transition-colors text-white/60 hover:text-white`}
                  aria-label="Menú de cuenta"
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                >
                  <AvatarCircle avatarImage={avatarImage} label={accountLabel} />
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                <Popover open={menuOpen} onClose={() => setMenuOpen(false)} role="menu" ariaLabel="Mi cuenta" className="!mt-1.5 w-[280px] max-w-[calc(100vw-2rem)] !py-0 overflow-hidden !border-gray-200 !rounded-xl">
                  <div className="px-4 py-3.5 flex items-center gap-3 border-b border-gray-100">
                    <AvatarCircle avatarImage={avatarImage} label={accountLabel} size={36} light />
                    <div className="min-w-0 flex flex-col">
                      <span className="text-sm font-semibold text-gray-900 truncate">{profileHandle ?? userEmail}</span>
                      {profileHandle && <span className="text-xs text-gray-500 truncate">{userEmail}</span>}
                    </div>
                  </div>
                  <div className="p-1.5">
                    <Link href={profileHref} role="menuitem" onClick={() => setMenuOpen(false)} className={ITEM_LINK}>
                      <User className="w-4 h-4 text-gray-600" />
                      Mi perfil
                    </Link>
                  </div>
                  <div className="p-1.5 border-t border-gray-100">
                    <MenuItem danger icon={<LogOut />} onClick={handleSignOut}>Cerrar sesión</MenuItem>
                  </div>
                </Popover>
              </div>
            </>
          ) : (
            <>
              <Link href="/admin/login" className="px-3 py-1.5 rounded-lg text-sm text-white/70 hover:text-white hover:bg-white/5 transition-colors">
                Ingresar
              </Link>
              <Link href="/admin/signup" className="px-3 py-1.5 rounded-lg text-sm bg-white text-gray-900 font-medium hover:bg-white/90 transition-colors">
                Probar 30 días gratis
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

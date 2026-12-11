'use client';

import { useEffect, useEffectEvent, useId, useRef, type ReactNode } from 'react';
import ModalPortal from '@/components/ui/ModalPortal';
import { getFocusables, focusQuiet } from '@/lib/focus';

/**
 * Panel lateral del panel de administración: 420 px a la derecha con fondo
 * oscuro desde `sm`, pantalla completa debajo. Se monta solo abierto.
 * Escape y clic en el fondo cierran; el foco entra al abrir, queda atrapado
 * y vuelve al botón que lo abrió al cerrar (mismo enfoque que Dialog).
 */
export default function Sheet({ open, onClose, title, children, footer }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const requestClose = useEffectEvent(() => onClose());

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const prev = document.activeElement as HTMLElement | null;
    focusQuiet(getFocusables(panel)[0] ?? panel);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = getFocusables(panel);
      if (items.length === 0) {
        e.preventDefault();
        focusQuiet(panel);
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!panel.contains(active)) {
        e.preventDefault();
        focusQuiet(e.shiftKey ? last : first);
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        focusQuiet(last);
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        focusQuiet(first);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (prev && prev !== document.body && prev.isConnected) focusQuiet(prev);
    };
  }, [open]);

  return (
    <ModalPortal open={open}>
      {open && (
        // atrium-ui: el portal cuelga del body y pierde el tema del panel.
        <div className="atrium-ui fixed inset-0 z-[200]">
          <div aria-hidden="true" data-sheet-overlay="" onClick={onClose} className="absolute inset-0 bg-[rgba(22,24,26,0.45)]" />
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className="absolute inset-y-0 right-0 flex flex-col w-full sm:w-[420px] bg-white text-gray-900 outline-none sm:border-l border-gray-200 shadow-[-12px_0_40px_-12px_rgba(22,24,26,0.25)]"
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <div className="shrink-0 flex items-center gap-3 px-5 py-4 border-b border-gray-200">
              <h2 id={titleId} className="m-0 flex-1 min-w-0 text-[17px] leading-snug font-semibold text-gray-900">{title}</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="-mr-2 w-11 h-11 sm:w-9 sm:h-9 shrink-0 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
            {footer != null && (
              <div className="shrink-0 flex items-center justify-end gap-2 flex-wrap px-5 py-4 border-t border-gray-200 bg-gray-50">{footer}</div>
            )}
          </div>
        </div>
      )}
    </ModalPortal>
  );
}

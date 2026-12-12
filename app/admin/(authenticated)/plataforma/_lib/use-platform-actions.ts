'use client';

import { useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import type { CompanyRow, Person } from './types';

/**
 * Acciones de escritura de Plataforma. `reload` se llama después de cada una
 * que sale bien. `busy` bloquea los botones mientras hay un pedido en vuelo.
 */
export function usePlatformActions(reload: () => void) {
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  // Pedido genérico al panel: la respuesta si salió bien, null si no. onConflict maneja un 409.
  const send = async (
    url: string,
    method: string,
    body: unknown,
    okMessage: string | null,
    errorMessage: string,
    onConflict?: (data: Record<string, unknown>) => Promise<void> | void,
  ): Promise<Record<string, unknown> | null> => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (okMessage) toast(okMessage);
        reload();
        return data;
      }
      if (res.status === 409 && onConflict) {
        await onConflict(data);
        return null;
      }
      toast(data.error ?? errorMessage, 'error');
      return null;
    } catch {
      toast(errorMessage, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const patch = async (id: string, body: Record<string, unknown>, okMessage: string): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/plataforma/empresas/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        toast(okMessage);
        reload();
        return true;
      }
      const data = await res.json().catch(() => ({}));
      toast(data.error ?? 'No se pudo guardar el cambio.', 'error');
      return false;
    } catch {
      toast('No se pudo guardar el cambio.', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Rescate: saca a una persona de su empresa sin chequear que quede un
  // administrador (p. ej. la única de una empresa bloqueada), para que pueda
  // volver a pedir acceso o aceptar otra invitación.
  const removeMember = async (m: Person, companyName: string) => {
    const ok = await confirm({
      title: 'Sacar de la empresa',
      message: `¿Sacar a ${m.email ?? m.displayName ?? 'esta persona'} de ${companyName}?`,
      confirmLabel: 'Sacar', cancelLabel: 'Cancelar', danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/plataforma/miembros/${m.id}`, { method: 'DELETE' });
      if (res.ok) {
        toast('Persona sacada de la empresa.');
        reload();
        return;
      }
      const data = await res.json().catch(() => ({}));
      toast(data.error ?? 'No se pudo sacar a la persona.', 'error');
    } catch {
      toast('No se pudo sacar a la persona.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // maxProjects solo cuenta al aprobar un pedido de pasar a cliente (el cupo con el que queda).
  const resolveQuotaRequest = (requestId: string, action: 'approve' | 'dismiss', maxProjects?: number) =>
    send(
      `/api/admin/plataforma/pedidos-cupo/${requestId}`,
      'PATCH',
      maxProjects === undefined ? { action } : { action, maxProjects },
      action === 'approve' ? (maxProjects === undefined ? 'Pedido aprobado: ya tienen el cupo nuevo.' : 'Pedido aprobado: la empresa pasó a cliente.') : 'Pedido descartado.',
      'No se pudo resolver el pedido.',
      // Otro click u otra pestaña ya lo resolvió: se recarga para ver cómo quedó.
      (data) => {
        toast(typeof data.error === 'string' ? data.error : 'Ese pedido ya se resolvió.', 'error');
        reload();
      },
    );

  // Abre una sesión de soporte de 2 horas (con un motivo opcional) y lleva a `to` (por defecto, los proyectos de la empresa).
  const enterSupport = async (c: Pick<CompanyRow, 'id' | 'name'>, to = '/admin/proyectos', reason?: string) => {
    const ok = await confirm({
      title: `Entrar como soporte a ${c.name}`,
      message: 'Vas a poder ver y cambiar todos sus proyectos durante 2 horas. Queda registrado.',
      confirmLabel: 'Entrar como soporte', cancelLabel: 'Cancelar',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/plataforma/soporte', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: c.id, ...(reason?.trim() ? { reason: reason.trim() } : {}) }),
      });
      if (res.ok) {
        window.location.assign(to);
        return;
      }
      const data = await res.json().catch(() => ({}));
      toast(data.error ?? 'No se pudo entrar como soporte.', 'error');
    } catch {
      toast('No se pudo entrar como soporte.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const leaveSupport = () =>
    send('/api/admin/plataforma/soporte', 'DELETE', undefined, 'Saliste del modo soporte.', 'No se pudo salir del modo soporte.');

  return { busy, send, patch, removeMember, resolveQuotaRequest, enterSupport, leaveSupport };
}

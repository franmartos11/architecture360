'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { createClient } from '@/lib/supabase/client';
import { COMPANY_ROLE_LABELS, type CompanyRole } from '@/lib/company-roles';
import type { AccessState } from '@/lib/access-gate';

interface AccessData {
  state: AccessState;
  company: { name: string } | null;
  invitations: { id: string; companyName: string; role: CompanyRole }[];
}

const CARD = 'rounded-[14px] border border-gray-200 bg-white p-5 sm:p-6 flex flex-col gap-3';
const PRIMARY_BTN = 'min-h-[44px] px-5 rounded-[10px] bg-brand-700 text-white text-sm font-semibold disabled:opacity-60';
const FIELD = 'w-full min-h-[44px] px-3.5 rounded-[10px] border border-gray-200 bg-white text-sm text-gray-900 outline-none focus:border-brand-700 placeholder:text-gray-500';

export default function AccesoPage() {
  const toast = useToast();
  const [data, setData] = useState<AccessData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const load = () => {
    fetch('/api/admin/acceso')
      .then((res) => {
        if (res.status === 401) { window.location.href = '/admin/login'; throw new Error('401'); }
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((d: AccessData) => {
        // Con empresa aprobada no hay nada que hacer acá.
        if (d.state === 'approved') { window.location.href = '/admin/proyectos'; return; }
        setData(d);
        setLoadError('');
      })
      .catch((err) => {
        if (err?.message === '401') return;
        console.error(err);
        setLoadError('No se pudo cargar tu estado de acceso. Probá de nuevo en un rato.');
      });
  };

  useEffect(load, []);

  const request = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const res = await fetch('/api/admin/acceso/solicitar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyName, note: note.trim() || undefined }),
      });
      if (res.ok) {
        toast('Pedido enviado.');
        load();
      } else {
        const body = await res.json().catch(() => ({}));
        toast(body.error ?? 'No se pudo enviar el pedido.', 'error');
        if (res.status === 409) load();
      }
    } catch {
      toast('No se pudo enviar el pedido.', 'error');
    } finally {
      setSending(false);
    }
  };

  const accept = async (id: string) => {
    setAcceptingId(id);
    try {
      const res = await fetch(`/api/admin/acceso/invitaciones/${id}/aceptar`, { method: 'POST' });
      if (res.ok) {
        toast('Invitación aceptada.');
        load();
      } else {
        const body = await res.json().catch(() => ({}));
        toast(body.error ?? 'No se pudo aceptar la invitación.', 'error');
      }
    } catch {
      toast('No se pudo aceptar la invitación.', 'error');
    } finally {
      setAcceptingId(null);
    }
  };

  // Retirar el pedido: borra la empresa pendiente (si es el único miembro)
  // para poder aceptar una invitación o volver a pedir.
  const withdraw = async () => {
    if (!window.confirm('¿Retirar el pedido de acceso? Vas a poder pedirlo de nuevo o aceptar una invitación.')) return;
    setWithdrawing(true);
    try {
      const res = await fetch('/api/admin/acceso/solicitud', { method: 'DELETE' });
      if (res.ok) {
        toast('Pedido retirado.');
      } else {
        const body = await res.json().catch(() => ({}));
        toast(body.error ?? 'No se pudo retirar el pedido.', 'error');
      }
      load();
    } catch {
      toast('No se pudo retirar el pedido.', 'error');
    } finally {
      setWithdrawing(false);
    }
  };

  const signOut = async () => {
    await createClient().auth.signOut();
    window.location.href = '/';
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F5F3EE]">
      <main className="max-w-[640px] mx-auto px-4 py-8 sm:px-10 sm:py-10 flex flex-col gap-6">
        <div>
          <h1 className="m-0 text-[36px] sm:text-[44px] leading-none font-semibold text-gray-900">Acceso</h1>
          <p className="m-0 mt-2 text-sm text-gray-600">El panel de Atrium funciona por empresa.</p>
        </div>

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && data.invitations.length > 0 && (
          <section className={CARD} aria-label="Invitaciones">
            <h2 className="m-0 text-lg font-semibold text-gray-900">Te invitaron a sumarte</h2>
            <p className="m-0 text-sm text-gray-600">
              {data.state === 'none'
                ? 'Aceptá la invitación para entrar al panel con esa empresa.'
                : data.state === 'pending'
                  ? 'Para aceptarla, primero retirá tu pedido de acceso.'
                  : 'Para aceptarla, primero tienen que sacarte de tu empresa actual.'}
            </p>
            <ul className="m-0 p-0 list-none flex flex-col gap-2.5">
              {data.invitations.map((inv) => (
                <li key={inv.id} className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-sm text-gray-900">
                    <strong>{inv.companyName}</strong> · {COMPANY_ROLE_LABELS[inv.role]}
                  </span>
                  <button type="button" onClick={() => accept(inv.id)} disabled={acceptingId !== null} className={PRIMARY_BTN}>
                    {acceptingId === inv.id ? 'Aceptando…' : 'Aceptar'}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Con invitaciones pendientes no se ofrece pedir acceso: pedirlo por error deja a la persona en una empresa nueva y ya no puede aceptar. */}
        {data?.state === 'none' && data.invitations.length === 0 && (
          <form onSubmit={request} className={CARD}>
            <h2 className="m-0 text-lg font-semibold text-gray-900">Pedí acceso para tu empresa</h2>
            <p className="m-0 text-sm text-gray-600">Lo revisamos y te avisamos cuando esté aprobada.</p>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-gray-900">
              Nombre de la empresa
              <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} maxLength={120} required className={FIELD} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-gray-900">
              Nota (opcional)
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3}
                placeholder="Contanos qué proyectos tenés o cómo pensás usar Atrium"
                className={`${FIELD} py-2.5 resize-y`} />
            </label>
            <button type="submit" disabled={sending || !companyName.trim()} className={`${PRIMARY_BTN} self-start`}>
              {sending ? 'Enviando…' : 'Pedir acceso'}
            </button>
          </form>
        )}

        {data?.state === 'pending' && (
          <section className={CARD}>
            <h2 className="m-0 text-lg font-semibold text-gray-900">Tu empresa está esperando aprobación</h2>
            <p className="m-0 text-sm text-gray-600">
              {data.company ? `«${data.company.name}» está en revisión. ` : ''}Apenas la aprobemos vas a poder entrar al panel.
            </p>
            <button type="button" onClick={withdraw} disabled={withdrawing}
              className="self-start min-h-[40px] text-sm font-semibold text-red-700 hover:underline disabled:opacity-60">
              {withdrawing ? 'Retirando…' : 'Retirar el pedido'}
            </button>
          </section>
        )}

        {data?.state === 'blocked' && (
          <section className={CARD}>
            <h2 className="m-0 text-lg font-semibold text-gray-900">El acceso de tu empresa está suspendido</h2>
            <p className="m-0 text-sm text-gray-600">
              {data.company ? `El acceso de «${data.company.name}» al panel está suspendido. ` : ''}Tus sitios publicados siguen funcionando. Escribinos si querés revisarlo.
            </p>
          </section>
        )}

        <div className="flex items-center gap-4 flex-wrap text-sm">
          <a href="/admin/portfolio" className="min-h-[40px] inline-flex items-center font-semibold text-brand-700 underline underline-offset-2">Mi perfil</a>
          <button type="button" onClick={signOut} className="min-h-[40px] font-semibold text-gray-600 hover:text-gray-900">Salir</button>
        </div>
      </main>
    </div>
  );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { createClient } from '@/lib/supabase/client';
import { COMPANY_ROLE_LABELS, type CompanyRole } from '@/lib/company-roles';
import type { AccessState } from '@/lib/access-gate';
import { hardNavigate } from '@/lib/hard-navigate';
import { whatsappVentasHref } from '@/lib/landing';

interface TrialInfo {
  code: string;
  expiresAt: string;
  waLink: string;
  result: null | 'numero_usado' | 'ya_tiene_empresa';
}
const REDIRECT_STATES: AccessState[] = ['approved', 'trial', 'trial_expired'];

interface AccessData {
  state: AccessState;
  company: { name: string } | null;
  invitations: { id: string; companyName: string; role: CompanyRole }[];
  trial?: TrialInfo | null;
}

const CARD = 'rounded-[14px] border border-gray-200 bg-white p-5 sm:p-6 flex flex-col gap-3';
const PRIMARY_BTN = 'min-h-[44px] px-5 rounded-[10px] bg-brand-700 text-white text-sm font-semibold disabled:opacity-60';
const FIELD = 'w-full min-h-[44px] px-3.5 rounded-[10px] border border-gray-200 bg-white text-sm text-gray-900 outline-none focus:border-brand-700 placeholder:text-gray-500';

export default function AccesoPage() {
  const toast = useToast();
  const [data, setData] = useState<AccessData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [step, setStep] = useState<1 | 2>(1);
  const [trial, setTrial] = useState<TrialInfo | null>(null);
  // Los nombres con los que se pidió el código vigente; null si se retomó desde el GET (no se conocen).
  const [sentNames, setSentNames] = useState<{ companyName: string; contactName: string } | null>(null);
  const [expired, setExpired] = useState(false);
  const [qr, setQr] = useState('');
  const [startError, setStartError] = useState('');
  const [sending, setSending] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const firstLoad = useRef(true);
  const ventasHref = whatsappVentasHref();

  const load = () => {
    fetch('/api/admin/acceso')
      .then((res) => {
        if (res.status === 401) { window.location.href = '/admin/login'; throw new Error('401'); }
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((d: AccessData) => {
        // Con empresa (aprobada o de prueba, vigente o vencida) no hay nada que hacer acá.
        if (REDIRECT_STATES.includes(d.state)) { hardNavigate('/admin/proyectos'); return; }
        setData(d);
        setLoadError('');
        if (d.state === 'none' && d.trial) {
          setTrial(d.trial);
          if (firstLoad.current) setStep(2);
        }
        firstLoad.current = false;
      })
      .catch((err) => {
        if (err?.message === '401') return;
        console.error(err);
        setLoadError('No se pudo cargar tu estado de acceso. Probá de nuevo en un rato.');
      });
  };

  useEffect(load, []);

  const waiting = data?.state === 'none' && step === 2 && !!trial && !trial.result && !expired;

  // Mientras se espera el mensaje: consulta cada 3 s con la pestaña visible; se corta al vencer el código.
  useEffect(() => {
    if (!waiting || !trial) return;
    const id = setInterval(() => {
      if (Date.now() >= new Date(trial.expiresAt).getTime()) { setExpired(true); return; }
      if (document.visibilityState === 'visible') load();
    }, 3000);
    return () => clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, trial?.expiresAt]);

  useEffect(() => {
    if (!trial || step !== 2) return;
    let cancelled = false;
    import('qrcode')
      .then((m) => m.default.toDataURL(trial.waLink, { margin: 1, width: 320, errorCorrectionLevel: 'M' }))
      .then((url) => { if (!cancelled) setQr(url); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [trial?.waLink, step]);

  const requestTrial = async () => {
    setSending(true);
    setStartError('');
    const names = { companyName: companyName.trim(), contactName: contactName.trim() };
    try {
      const res = await fetch('/api/admin/acceso/prueba', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(names),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setTrial({ code: body.code, expiresAt: body.expiresAt, waLink: body.waLink, result: null });
        setSentNames(names);
        setExpired(false);
        setStep(2);
      } else {
        setStartError(body.error ?? 'No se pudo empezar la prueba.');
        if (res.status === 409) load();
      }
    } catch {
      setStartError('No se pudo empezar la prueba.');
    } finally {
      setSending(false);
    }
  };

  // Si se retomó el código desde el GET, los nombres no se conocen: se vuelven a pedir en el paso 1.
  const pedirOtro = () => {
    if (!companyName.trim() || !contactName.trim()) { setStep(1); return; }
    void requestTrial();
  };

  // Con un código vigente y los nombres cambiados: se actualizan en ese mismo código.
  const renameTrial = async (names: { companyName: string; contactName: string }) => {
    setSending(true);
    setStartError('');
    try {
      const res = await fetch('/api/admin/acceso/prueba', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(names),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setSentNames(names);
        setStep(2);
      } else {
        setStartError(body.error ?? 'No se pudo cambiar el nombre.');
        // Sin código vigente, el próximo "Seguir" pide uno nuevo.
        if (res.status === 404) setTrial(null);
        if (res.status === 409) load();
      }
    } catch {
      setStartError('No se pudo cambiar el nombre.');
    } finally {
      setSending(false);
    }
  };

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    // Con un código vigente, volver del paso 1 no pide otro: si cambiaron los
    // nombres, se guardan en ese código.
    if (trial && !expired) {
      const names = { companyName: companyName.trim(), contactName: contactName.trim() };
      const same = sentNames && sentNames.companyName === names.companyName && sentNames.contactName === names.contactName;
      if (same || trial.result) { setStep(2); return; }
      void renameTrial(names);
      return;
    }
    void requestTrial();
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

        {/* Con invitaciones pendientes no se ofrece la prueba: empezarla por error deja a la persona en una empresa nueva y ya no puede aceptar. */}
        {data?.state === 'none' && data.invitations.length === 0 && (
          step === 1 || !trial ? (
            <form onSubmit={start} className={CARD}>
              <h2 className="m-0 text-lg font-semibold text-gray-900">Empezá tu prueba</h2>
              <p className="m-0 text-sm text-gray-600">30 días para cargar y publicar un proyecto. Sin tarjeta.</p>
              <label className="flex flex-col gap-1.5 text-sm font-medium text-gray-900">
                Nombre de la empresa
                <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} maxLength={120} required className={FIELD} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium text-gray-900">
                Tu nombre
                <input value={contactName} onChange={(e) => setContactName(e.target.value)} maxLength={80} required className={FIELD} />
              </label>
              {startError && <p role="alert" className="m-0 text-sm text-red-700">{startError}</p>}
              {startError && ventasHref && (
                <a href={ventasHref} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-brand-700 underline underline-offset-2">¿No te funciona? Escribinos</a>
              )}
              <button type="submit" disabled={sending || !companyName.trim() || !contactName.trim()} className={`${PRIMARY_BTN} self-start`}>
                {sending ? 'Un momento…' : 'Seguir'}
              </button>
            </form>
          ) : (
            <section className={CARD} aria-label="Verificá tu WhatsApp">
              <h2 className="m-0 text-lg font-semibold text-gray-900">Verificá tu WhatsApp</h2>
              {trial.result === 'numero_usado' ? (
                <>
                  <p role="alert" className="m-0 text-sm text-gray-900 font-medium">Este número ya usó la prueba</p>
                  <p className="m-0 text-sm text-gray-600">Hablá con ventas y vemos cómo seguir.</p>
                </>
              ) : trial.result === 'ya_tiene_empresa' ? (
                <p role="alert" className="m-0 text-sm text-gray-900 font-medium">Tu cuenta ya tiene una empresa. Recargá la página para entrar.</p>
              ) : expired ? (
                <>
                  <p role="alert" className="m-0 text-sm text-gray-900 font-medium">El código venció</p>
                  <button type="button" onClick={pedirOtro} disabled={sending} className={`${PRIMARY_BTN} self-start`}>
                    {sending ? 'Un momento…' : 'Pedir otro'}
                  </button>
                  {startError && <p role="alert" className="m-0 text-sm text-red-700">{startError}</p>}
                </>
              ) : (
                <>
                  <p className="m-0 text-sm text-gray-600">
                    Mandanos el mensaje con tu código desde tu WhatsApp. Es para confirmar que sos una persona y que cada empresa usa la prueba una sola vez.
                  </p>
                  <a href={trial.waLink} target="_blank" rel="noopener noreferrer"
                    className={`${PRIMARY_BTN} inline-flex items-center justify-center text-center no-underline`}>
                    Abrir WhatsApp
                  </a>
                  {qr && (
                    <div className="hidden sm:flex flex-col items-start gap-1.5">
                      <img src={qr} alt="QR para abrir WhatsApp desde el celular" width={160} height={160} />
                      <span className="text-xs text-gray-600">O escanealo con tu celular.</span>
                    </div>
                  )}
                  <p className="m-0 text-sm text-gray-600" aria-live="polite">Esperando tu mensaje…</p>
                </>
              )}
              {ventasHref && (
                <a href={ventasHref} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-brand-700 underline underline-offset-2">¿No te funciona? Escribinos</a>
              )}
              <button type="button" onClick={() => setStep(1)} className="self-start min-h-[40px] text-sm font-semibold text-gray-600 hover:text-gray-900">
                Cambiar el nombre
              </button>
            </section>
          )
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

'use client';

import { useEffect, useState } from 'react';
import { SegmentedTabs } from '@/components/admin/panel-ui';
import { useToast } from '@/components/ui/ToastProvider';
import { withActiveProject } from '@/lib/active-project-context';
import { normalizarEmailAvisos, normalizarWhatsapp, type ContactoModo, type ContactoOrigen } from '@/lib/contacto';

// "Botón de consulta": los "Consultar" del sitio abren el formulario o
// WhatsApp directo con el mensaje ya escrito, al número del bot o a uno
// cargado a mano. Administrador en adelante.
// Spec: docs/superpowers/specs/2026-12-02-boton-consulta-whatsapp-design.md

const ERROR_NUMERO = 'Tiene que tener entre 8 y 15 dígitos, con código de país (ej. 549351…).';

export default function BotonConsulta({ projectId, modo: modoInicial, origen: origenInicial, manual: manualInicial, email: emailInicial = null, emailActivo: emailActivoInicial = true, puede }: {
  projectId: string;
  modo: ContactoModo;
  origen: ContactoOrigen;
  manual: string | null;
  /** Correo extra que recibe los avisos de consultas. */
  email?: string | null;
  /** Interruptor del correo de avisos: apagado no manda nada, pero el correo queda. */
  emailActivo?: boolean;
  puede: boolean;
}) {
  const toast = useToast();
  const [modo, setModo] = useState(modoInicial);
  const [origen, setOrigen] = useState(origenInicial);
  // Lo guardado y lo que se está escribiendo, por separado: el campo solo
  // guarda al salir, y solo si cambió.
  const [manual, setManual] = useState(manualInicial ?? '');
  const [borrador, setBorrador] = useState(manualInicial ?? '');
  const [errorNumero, setErrorNumero] = useState<string | null>(null);
  const [numeroBot, setNumeroBot] = useState<string | null>(null);
  const [email, setEmail] = useState(emailInicial ?? '');
  const [borradorEmail, setBorradorEmail] = useState(emailInicial ?? '');
  const [errorEmail, setErrorEmail] = useState<string | null>(null);
  const [emailActivo, setEmailActivo] = useState(emailActivoInicial);

  useEffect(() => {
    let vivo = true;
    fetch(withActiveProject('/api/admin/whatsapp-bot', projectId))
      .then(res => (res.ok ? res.json() : null))
      .then((data: { bot?: { estado?: string; numero?: string | null } | null } | null) => {
        if (!vivo) return;
        const bot = data?.bot;
        setNumeroBot(bot?.estado === 'conectado' && bot.numero ? bot.numero : null);
      })
      .catch(() => {});
    return () => { vivo = false; };
  }, [projectId]);

  const guardar = async (body: Record<string, unknown>, deshacer: () => void) => {
    try {
      const res = await fetch(withActiveProject('/api/admin/project', projectId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      deshacer();
      toast('No se pudo guardar el botón de consulta.', 'error');
    }
  };

  const cambiarModo = (valor: ContactoModo) => {
    if (valor === modo) return;
    const antes = modo;
    setModo(valor);
    void guardar({ contactoModo: valor }, () => setModo(antes));
  };

  const cambiarOrigen = (valor: ContactoOrigen) => {
    if (valor === origen) return;
    const antes = origen;
    setOrigen(valor);
    void guardar({ contactoWhatsappOrigen: valor }, () => setOrigen(antes));
  };

  const guardarNumero = () => {
    const texto = borrador.trim();
    if (texto && !normalizarWhatsapp(texto)) {
      setErrorNumero(ERROR_NUMERO);
      return;
    }
    setErrorNumero(null);
    // Sin cambios no se guarda nada (ni se pasa a "Otro número"): pasar por
    // el campo con Tab o un clic no puede cambiar a dónde van las consultas.
    if (texto === manual) return;
    const antes = { origen, manual };
    setManual(texto);
    setOrigen('manual');
    void guardar(
      { contactoWhatsappOrigen: 'manual', contactoWhatsappManual: texto || null },
      () => { setOrigen(antes.origen); setManual(antes.manual); setBorrador(antes.manual); },
    );
  };

  const guardarEmail = () => {
    const texto = borradorEmail.trim();
    const normal = normalizarEmailAvisos(texto);
    if (texto && !normal) {
      setErrorEmail('Revisá el correo (ej. nombre@gmail.com).');
      return;
    }
    setErrorEmail(null);
    const valor = normal ?? '';
    setBorradorEmail(valor);
    if (valor === email) return;
    const antes = email;
    setEmail(valor);
    void guardar({ consultasEmail: valor || null }, () => { setEmail(antes); setBorradorEmail(antes); });
  };

  const cambiarEmailActivo = () => {
    const antes = emailActivo;
    setEmailActivo(!antes);
    void guardar({ consultasEmailActivo: !antes }, () => setEmailActivo(antes));
  };

  const numeroEfectivo = origen === 'bot' ? numeroBot : normalizarWhatsapp(manual);

  return (
    <section className="rounded-2xl border border-gray-200 bg-white">
      <fieldset disabled={!puede} className="m-0 p-0 border-0 min-w-0">
        <div className="px-5 sm:px-6 py-4 border-b border-gray-200 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-gray-900">Botón de consulta</h2>
            <p className="m-0 mt-0.5 text-[13px] text-gray-600">Qué pasa cuando alguien toca «Consultar» en tu sitio.</p>
          </div>
          <SegmentedTabs label="Botón de consulta" value={modo} onChange={cambiarModo}
            options={[{ value: 'formulario', label: 'Formulario' }, { value: 'whatsapp', label: 'WhatsApp directo' }]} />
        </div>
        <div className="px-5 sm:px-6 py-5 flex flex-col gap-4">
          <p className="m-0 text-[13px] leading-relaxed text-gray-600">
            {modo === 'whatsapp'
              ? 'Los botones abren WhatsApp con el mensaje ya escrito (la unidad, el plan o la cuota que estaba mirando). Los botones de Email y Teléfono siguen abriendo el formulario.'
              : 'Los botones abren el formulario: la consulta queda guardada en Leads. Si hay número de WhatsApp, el formulario también ofrece escribir por WhatsApp.'}
          </p>

          <div className="flex flex-col gap-2.5">
            <span className="text-sm font-semibold text-gray-900">Número de WhatsApp</span>
            <label className={`flex items-start gap-2.5 text-sm ${numeroBot ? 'text-gray-900' : 'text-gray-500'}`}>
              <input type="radio" name={`origen-${projectId}`} className="mt-0.5" checked={origen === 'bot'}
                disabled={!numeroBot} onChange={() => cambiarOrigen('bot')} />
              <span>
                Usar el del bot{numeroBot ? ` (+${numeroBot})` : ''}
                {!numeroBot && (
                  <span className="block text-[13px] text-gray-500">Conectá el bot en Leads → Bot de WhatsApp para usar su número.</span>
                )}
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-sm text-gray-900">
              <input type="radio" name={`origen-${projectId}`} className="mt-0.5" checked={origen === 'manual'}
                onChange={() => cambiarOrigen('manual')} />
              <span>Otro número</span>
            </label>
            <div className="pl-6 flex flex-col gap-1">
              <input
                type="tel"
                inputMode="tel"
                aria-label="Número de WhatsApp"
                placeholder="Ej. 5493514556677"
                value={borrador}
                onChange={e => { setBorrador(e.target.value); setErrorNumero(null); }}
                onBlur={guardarNumero}
                aria-invalid={!!errorNumero}
                className="w-full max-w-xs h-10 px-3 rounded-lg border border-gray-300 text-sm text-gray-900 outline-none focus:border-gray-900 disabled:bg-gray-50"
              />
              {errorNumero
                ? <span className="text-xs text-red-700">{errorNumero}</span>
                : <span className="text-xs text-gray-500">Con código de país y de área, sin el 0 ni el 15.</span>}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3 max-w-xs">
              <label htmlFor={`consultas-email-${projectId}`} className="text-sm font-semibold text-gray-900">Correo para avisos de consultas</label>
              <button
                type="button"
                role="switch"
                aria-checked={emailActivo}
                aria-label="Mandar avisos a este correo"
                onClick={cambiarEmailActivo}
                className={`relative shrink-0 w-11 h-7 rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${emailActivo ? 'bg-brand-700' : 'bg-gray-300'}`}
              >
                <span className={`absolute top-[3px] w-[22px] h-[22px] rounded-full bg-white shadow transition-[left] ${emailActivo ? 'left-[19px]' : 'left-[3px]'}`} />
              </button>
            </div>
            <input
              id={`consultas-email-${projectId}`}
              type="email"
              inputMode="email"
              autoComplete="off"
              placeholder="Ej. ventas@tuempresa.com"
              value={borradorEmail}
              onChange={e => { setBorradorEmail(e.target.value); setErrorEmail(null); }}
              onBlur={guardarEmail}
              aria-invalid={!!errorEmail}
              className="w-full max-w-xs h-10 px-3 rounded-lg border border-gray-300 text-sm text-gray-900 outline-none focus:border-gray-900 disabled:bg-gray-50"
            />
            {errorEmail
              ? <span className="text-xs text-red-700">{errorEmail}</span>
              : <span className="text-xs text-gray-500">
                  {emailActivo
                    ? 'Le llega un mail con cada consulta de este proyecto, además de al equipo. No necesita cuenta.'
                    : 'Apagado: no se le manda nada. El correo queda guardado para cuando lo prendas.'}
                </span>}
          </div>

          {modo === 'whatsapp' && !numeroEfectivo && (
            <p className="m-0 text-[13px] text-amber-800">Sin número de WhatsApp, los botones siguen abriendo el formulario.</p>
          )}
          {!puede && <p className="m-0 text-xs text-gray-600">Solo un administrador o el dueño puede cambiar esto.</p>}
        </div>
      </fieldset>
    </section>
  );
}

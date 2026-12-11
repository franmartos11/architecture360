'use client';

import { useId, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/ToastProvider';
import { btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import { COMPANY_ROLES, COMPANY_ROLE_LABELS, type CompanyRole } from '@/lib/company-roles';
import { MAX_INVITES, parseInviteEmails, type InviteEstado, type InviteResult } from '@/lib/company/invite-emails';

const btnMain = `${btnPrimary} !min-h-[44px] sm:!min-h-10 !px-4`;
const btn = `${btnSecondary} !min-h-[44px] sm:!min-h-10 !px-4`;

/** Qué puede hacer cada rol, para elegir al invitar. */
export const ROLE_HINTS: Record<CompanyRole, string> = {
  administrador: 'Maneja el equipo, el cupo y todos los proyectos. También atiende consultas.',
  gestor: 'Atiende las consultas y ve las métricas. También carga y edita proyectos.',
  editor: 'Carga y edita proyectos. No ve consultas ni métricas.',
};

const MOTIVO: Record<Exclude<InviteEstado, 'invitada'>, string> = {
  ya_miembro: 'ya está en el equipo',
  ya_invitada: 'ya tenía una invitación pendiente',
  limite: 'llegaste al límite de invitaciones por hora: probá más tarde',
  error: 'no se pudo: probá de nuevo',
};

/**
 * Invitar a una o varias personas (hasta MAX_INVITES) con el mismo rol. Si
 * alguna no se pudo invitar, queda abierto con el detalle; las que vale la
 * pena reintentar (límite o error) quedan en el campo.
 */
export default function InviteDialog({ companyName, onClose, onInvited }: {
  companyName: string;
  onClose: () => void;
  /** Se invitó al menos a una: recargar la ficha. */
  onInvited: () => void;
}) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [role, setRole] = useState<CompanyRole>('editor');
  const [busy, setBusy] = useState(false);
  const [noInvitadas, setNoInvitadas] = useState<InviteResult[]>([]);
  const hintId = useId();

  const { validos, invalidos } = parseInviteEmails(text);
  const demasiados = validos.length > MAX_INVITES;
  const puede = validos.length > 0 && invalidos.length === 0 && !demasiados && !busy;

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!puede) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/empresa/invitaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails: validos, role }),
      });
      const body = await res.json().catch(() => ({})) as { error?: string; resultados?: InviteResult[] };
      const resultados = body.resultados;
      if (!resultados) { toast(body.error ?? 'No se pudo invitar.', 'error'); return; }

      const invitadas = resultados.filter((r) => r.estado === 'invitada');
      const resto = resultados.filter((r) => r.estado !== 'invitada');
      if (invitadas.length) {
        toast(invitadas.length === 1 ? `Invitación enviada a ${invitadas[0].email}.` : `Se enviaron ${invitadas.length} invitaciones.`);
        onInvited();
      }
      if (resto.length === 0) { onClose(); return; }
      setNoInvitadas(resto);
      setText(resto.filter((r) => r.estado === 'limite' || r.estado === 'error').map((r) => r.email).join('\n'));
    } catch {
      toast('No se pudo invitar.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const label = validos.length > 1 ? `Invitar a ${validos.length}` : 'Invitar';

  return (
    <Dialog
      open onClose={onClose} title={`Invitar a ${companyName}`} size="md" variant="sheet"
      description="Les llega un mail para sumarse. Entran con ese mismo mail."
      footer={(
        <>
          <button type="button" onClick={onClose} className={btn}>{noInvitadas.length && !text.trim() ? 'Listo' : 'Cancelar'}</button>
          <button type="submit" form="invitar-form" disabled={!puede} className={btnMain}>{busy ? 'Invitando…' : label}</button>
        </>
      )}
    >
      <form id="invitar-form" onSubmit={submit} className="flex flex-col gap-5">
        {noInvitadas.length > 0 && (
          <div role="status" className="rounded-[10px] bg-amber-50 border border-amber-200 p-3 flex flex-col gap-1.5">
            <p className="m-0 text-sm font-medium text-amber-900">
              {noInvitadas.length === 1 ? 'Una no se pudo invitar:' : `${noInvitadas.length} no se pudieron invitar:`}
            </p>
            <ul className="m-0 pl-4 flex flex-col gap-1 text-[13px] text-amber-900">
              {noInvitadas.map((r) => (
                <li key={r.email}><span className="break-all">{r.email}</span>: {MOTIVO[r.estado as keyof typeof MOTIVO]}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-1.5 text-[13px] font-medium text-gray-700">
          <label htmlFor={`${hintId}-mails`}>Mails</label>
          <textarea
            id={`${hintId}-mails`} value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus
            aria-describedby={hintId} placeholder={'ana@ejemplo.com, beto@ejemplo.com'}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit(); }}
            className={`${fieldClass} !min-h-[88px] py-2.5 resize-y`}
          />
          <span id={hintId} className="font-normal text-gray-600">
            {invalidos.length > 0
              ? <span className="text-red-700">Revisá: {invalidos.join(', ')}</span>
              : demasiados
                ? <span className="text-red-700">Son {validos.length}: de a {MAX_INVITES} como máximo.</span>
                : validos.length > 1
                  ? `${validos.length} mails.`
                  : `Uno o varios, separados por coma o en renglones (hasta ${MAX_INVITES}).`}
          </span>
        </div>

        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
          <legend className="mb-1.5 text-[13px] font-medium text-gray-700">Rol</legend>
          {COMPANY_ROLES.map((r) => (
            <label
              key={r}
              className={`flex items-start gap-3 rounded-[10px] border p-3 cursor-pointer transition-colors ${role === r ? 'border-gray-900 bg-gray-50' : 'border-gray-200 hover:border-gray-300'}`}
            >
              <input type="radio" name="rol" value={r} checked={role === r} onChange={() => setRole(r)} className="mt-0.5 size-4 accent-gray-900" />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-gray-900">{COMPANY_ROLE_LABELS[r]}</span>
                <span className="text-[13px] text-gray-600">{ROLE_HINTS[r]}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </form>
    </Dialog>
  );
}

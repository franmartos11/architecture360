'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui/ToastProvider';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { COMPANY_ROLES, COMPANY_ROLE_LABELS, isCompanyRole, type CompanyRole } from '@/lib/company-roles';
import { contactLink, daysSince } from '@/lib/platform-overview';
import { Avatar, Badge, Card, CardHeader, btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import Popover, { MenuItem } from '@/components/ui/Popover';
import ResponsiveTable from '@/components/admin/ResponsiveTable';
import type { CompanyRow, Person, ProjectRow } from '../_lib/types';
import { SIGNAL_TONE, STATUS_TEXT, STATUS_TONE, daysLabel, fmtDate, fmtUsd, motivosText, plural, roleLabel, signalLabel, trialLabel } from '../_lib/format';
import { useEmpresas } from './EmpresasContext';

const BASE = '/admin/plataforma/empresas';
const btn = `${btnSecondary} !min-h-[44px] sm:!min-h-10 !px-4`;
const btnMain = `${btnPrimary} !min-h-[44px] sm:!min-h-10 !px-4`;
const linkBtn = 'inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-semibold text-brand-700 hover:underline disabled:opacity-60';
const dangerBtn = 'inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-semibold text-red-700 hover:underline disabled:opacity-60';
const selectClass = `${fieldClass} !min-h-[44px] sm:!min-h-10`;

function Stat({ label, value, warn = false }: { label: string; value: React.ReactNode; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 px-4 py-3.5 min-w-0 border-gray-100 [&:nth-child(n+3)]:border-t sm:[&:nth-child(n+3)]:border-t-0 sm:[&:not(:first-child)]:border-l max-sm:[&:nth-child(even)]:border-l">
      <span className="text-xs text-gray-600">{label}</span>
      <span className={`text-[17px] font-semibold tabular-nums ${warn ? 'text-amber-800' : 'text-gray-900'}`}>{value}</span>
    </div>
  );
}

export default function EmpresaDetail({ id }: { id: string }) {
  const search = useSearchParams();
  const qs = search.toString();
  const { companies, people, aiMonthly, support, summary, ready, rows, now, busy, send, patch, removeMember, resolveQuotaRequest, enterSupport } = useEmpresas();
  const c = companies?.find((x) => x.id === id);
  const row = rows.find((r) => r.id === id);

  if (!companies || !ready) return <p className="m-0 text-sm text-gray-600">Cargando…</p>;
  if (!c || !row) {
    return (
      <Card>
        <p className="m-0 text-base font-semibold text-gray-900">No encontramos esa empresa</p>
        <p className="m-0 mt-1 text-sm text-gray-600">Puede que se haya borrado o que el link esté mal.</p>
        <a href={BASE} className={`${linkBtn} mt-2 !px-0`}>← Volver a Empresas</a>
      </Card>
    );
  }
  const members = (people ?? []).filter((p) => p.company?.id === c.id);
  return (
    <Detail
      key={c.id}
      c={c}
      leads30={row.leads30}
      signals={row.signals}
      uncontacted={row.uncontacted}
      members={members}
      ai={aiMonthly ? (aiMonthly.companies.find((x) => x.id === c.id)?.usd ?? 0) : null}
      days={summary?.days ?? 30}
      supportHere={support?.active?.companyId === c.id}
      supportAvailable={!!support}
      backHref={qs ? `${BASE}?${qs}` : BASE}
      all={companies}
      now={now}
      ctx={{ busy, send, patch, removeMember, resolveQuotaRequest, enterSupport }}
    />
  );
}

type Ctx = Pick<ReturnType<typeof useEmpresas>, 'busy' | 'send' | 'patch' | 'removeMember' | 'resolveQuotaRequest' | 'enterSupport'>;

function Detail({ c, leads30, signals, uncontacted, members, ai, days, supportHere, supportAvailable, backHref, all, now, ctx }: {
  c: CompanyRow; leads30: number; signals: ReturnType<typeof useEmpresas>['rows'][number]['signals']; uncontacted: number;
  members: Person[]; ai: number | null; days: number; supportHere: boolean; supportAvailable: boolean; backHref: string; all: CompanyRow[];
  /** La hora del servidor en el primer render (la de EmpresasShell): la hidratación coincide. */
  now: Date; ctx: Ctx;
}) {
  const { busy, send, patch, removeMember, resolveQuotaRequest, enterSupport } = ctx;
  const toast = useToast();
  const confirm = useConfirm();
  const pending = c.status === 'pending';
  const trial = c.status === 'trial';
  const [convertQuota, setConvertQuota] = useState(1);
  const link = contactLink(c.adminNotes, c.requestedBy?.email ?? null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [supportReason, setSupportReason] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(c.name);
  // Cupo en edición: null = el guardado (o 1 al aprobar una pendiente).
  const [quotaDraft, setQuotaDraft] = useState<number | null>(null);
  const minQuota = c.projectCount;
  const quota = Math.max(minQuota, quotaDraft ?? (pending ? Math.max(1, c.projectCount) : c.maxProjects));
  const setQuota = (fn: (q: number) => number) => setQuotaDraft(Math.max(minQuota, fn(quota)));
  const [movingProject, setMovingProject] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addRole, setAddRole] = useState<CompanyRole>('editor');
  const saved = { contactName: c.adminNotes?.contactName ?? '', contactEmail: c.adminNotes?.contactEmail ?? '', contactPhone: c.adminNotes?.contactPhone ?? '', notes: c.adminNotes?.notes ?? '' };
  const [draft, setDraft] = useState(saved);
  const dirty = (Object.keys(saved) as (keyof typeof saved)[]).some((k) => saved[k] !== draft[k]);

  const lastSeen = (iso: string | null) => daysLabel(daysSince(iso, now));

  const addPerson = async (move = false): Promise<void> => {
    const email = addEmail.trim();
    if (!email) return;
    const done = await send(
      `/api/admin/plataforma/empresas/${c.id}/miembros`, 'POST',
      { email, role: addRole, ...(move ? { move: true } : {}) },
      null, 'No se pudo agregar a la persona.',
      async (data) => {
        if (data.needsMove) {
          const from = String(data.fromCompany ?? 'otra empresa');
          const ok = await confirm({
            title: `Mover a ${c.name}`,
            message: `${email} está en ${from}. ¿La movés a ${c.name}? Sus proyectos se quedan en ${from}.`,
            confirmLabel: 'Mover', cancelLabel: 'Cancelar',
          });
          if (ok) await addPerson(true);
          return;
        }
        toast(String(data.error ?? 'No se pudo agregar a la persona.'), 'error');
      },
    );
    if (done) {
      toast(
        done.result === 'invited' ? `${email} no tiene cuenta: le mandamos una invitación por mail.`
          : done.result === 'moved' ? `${email} pasó a ${c.name}.` : `${email} ya está en ${c.name}.`,
      );
      setAddEmail('');
    }
  };

  const moveProject = async (p: ProjectRow) => {
    const target = all.find((x) => x.id === moveTarget);
    if (!target) return;
    const after = target.projectCount + 1;
    const lines = [`Se van con el proyecto el sitio, el dominio, las consultas, las visitas y el bot. La gente de ${c.name} deja de verlo.`];
    if (after > target.maxProjects) lines.push(`${target.name} va a quedar con ${after} proyectos y su cupo es ${target.maxProjects}.`);
    if (target.status === 'pending') lines.push(`${target.name} todavía no está aprobada: hasta que la apruebes, su gente no ve el proyecto y el chat del sitio queda apagado.`);
    lines.push('Si el tema usa una fuente subida por la empresa, la vista previa vuelve a la fuente estándar.');
    if (!(await confirm({ title: `Pasar ${p.name} a ${target.name}`, message: lines.join(' '), confirmLabel: 'Pasar el proyecto', cancelLabel: 'Cancelar', danger: true }))) return;
    const done = await send(`/api/admin/plataforma/proyectos/${p.id}/mover`, 'POST', { companyId: target.id }, `${p.name} ahora es de ${target.name}.`, 'No se pudo pasar el proyecto.');
    if (done) { setMovingProject(null); setMoveTarget(''); }
  };

  const changeRole = (m: Person, role: CompanyRole) =>
    send(`/api/admin/plataforma/miembros/${m.id}`, 'PATCH', { role }, 'Rol actualizado.', 'No se pudo cambiar el rol.');
  const cancelInvitation = async (invId: string, email: string) => {
    if (!(await confirm({ message: `¿Cancelar la invitación a ${email}?`, confirmLabel: 'Cancelar invitación', cancelLabel: 'Volver', danger: true }))) return;
    void send(`/api/admin/plataforma/invitaciones/${invId}`, 'DELETE', undefined, 'Invitación cancelada.', 'No se pudo cancelar la invitación.');
  };
  const saveNotes = () => send(`/api/admin/plataforma/empresas/${c.id}/notas`, 'PUT', draft, 'Notas guardadas', 'No se pudieron guardar las notas');

  const moving = c.projects.find((p) => p.id === movingProject);

  return (
    <div className="flex flex-col gap-4">
      <a href={backHref} className={`${linkBtn} xl:hidden !px-0 self-start`}>← Empresas</a>

      <Card padded={false}>
        <div className="p-5 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="m-0 text-lg font-semibold text-gray-900 break-words min-w-0">{c.name}</h2>
              <Badge tone={STATUS_TONE[c.status]}>{STATUS_TEXT[c.status]}</Badge>
            </div>
            {c.requestedBy && (
              <p className="m-0 text-[13px] text-gray-600 break-words">
                Alta pedida por {c.requestedBy.displayName ?? c.requestedBy.email ?? 'alguien'}
                {c.requestedBy.displayName && c.requestedBy.email && ` (${c.requestedBy.email})`} el {fmtDate(c.createdAt)}
              </p>
            )}
            {c.requestNote && <p className="m-0 text-sm text-gray-900">“{c.requestNote}”</p>}
            {signals.length > 0 && (
              <div className="flex gap-1.5 flex-wrap mt-1">
                {signals.map((s) => <Badge key={s} tone={SIGNAL_TONE[s]} dot>{signalLabel(s, uncontacted)}</Badge>)}
              </div>
            )}
          </div>

          <div className="flex gap-2 flex-wrap items-center">
            {supportAvailable && (supportHere
              ? <a href="/admin/tablero" className={btnMain}>En soporte · ir al tablero</a>
              : (
                <>
                  <input
                    value={supportReason} onChange={(e) => setSupportReason(e.target.value)} maxLength={200}
                    placeholder="Motivo (opcional)" aria-label="Motivo del soporte" className={`${fieldClass} !w-48 max-sm:!w-full`}
                  />
                  <button type="button" disabled={busy} onClick={() => enterSupport(c, '/admin/tablero', supportReason)} className={btnMain}>Entrar como soporte</button>
                </>
              ))}
            {link && (
              <a href={link.href} className={btn} {...(link.kind === 'whatsapp' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                Escribir{link.kind === 'whatsapp' ? ' por WhatsApp' : ' por mail'}
              </a>
            )}
            <div className="relative">
              <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-haspopup="menu" aria-expanded={menuOpen} className={btn}>
                Ajustes y más
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
              </button>
              <Popover open={menuOpen} onClose={() => setMenuOpen(false)} role="menu" ariaLabel={`Ajustes de ${c.name}`} align="start" className="min-w-[220px]">
                <MenuItem onClick={() => { setMenuOpen(false); setName(c.name); setRenaming(true); }}>Renombrar</MenuItem>
                {pending && (
                  <MenuItem disabled={busy} onClick={() => { setMenuOpen(false); void patch(c.id, { action: 'approve', maxProjects: quota }, 'Empresa aprobada.'); }}>
                    Aprobar con cupo {quota}
                  </MenuItem>
                )}
                {c.status === 'blocked' ? (
                  <MenuItem disabled={busy} onClick={() => { setMenuOpen(false); void patch(c.id, { action: 'unblock' }, 'Empresa desbloqueada.'); }}>Desbloquear</MenuItem>
                ) : (
                  <MenuItem
                    danger disabled={busy}
                    onClick={async () => {
                      setMenuOpen(false);
                      const ok = await confirm({
                        title: `Bloquear ${c.name}`,
                        message: 'Su gente no va a poder usar el panel y se apagan el bot y el chat. El sitio, los leads y el dominio siguen andando.',
                        confirmLabel: 'Bloquear', cancelLabel: 'Cancelar', danger: true,
                      });
                      if (ok) void patch(c.id, { action: 'block' }, 'Empresa bloqueada.');
                    }}
                  >
                    Bloquear
                  </MenuItem>
                )}
              </Popover>
            </div>
          </div>

          {renaming && (
            <form
              className="flex gap-2 flex-wrap"
              onSubmit={(e) => { e.preventDefault(); void patch(c.id, { action: 'rename', name }, 'Nombre actualizado.').then((ok) => { if (ok) setRenaming(false); }); }}
            >
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus aria-label={`Nombre de ${c.name}`} className={`${fieldClass} flex-1 min-w-[200px]`} />
              <button type="submit" disabled={busy || !name.trim() || name.trim() === c.name} className={btnMain}>Cambiar nombre</button>
              <button type="button" onClick={() => setRenaming(false)} className={btn}>Cancelar</button>
            </form>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-gray-100">
          <Stat label="Proyectos" value={`${c.projectCount} / ${c.maxProjects}`} warn={c.maxProjects > 0 && c.projectCount >= c.maxProjects} />
          <Stat label="Personas" value={c.memberCount} />
          <Stat label={`Consultas ${days} d`} value={leads30} />
          <Stat label="IA del mes" value={ai === null ? '—' : <a href="/admin/plataforma/uso-ia" className="hover:underline" title="Ver el detalle en Uso de IA">{fmtUsd(ai)}</a>} />
        </div>
      </Card>

      {trial && (
        <Card>
          <CardHeader title="Prueba" />
          <p className="m-0 text-sm text-gray-900">
            <strong className="font-semibold">{trialLabel(c.trialEndsAt, now)}</strong>
            {c.trialEndsAt && <span className="text-gray-600"> · vence el {fmtDate(c.trialEndsAt)}</span>}
            {c.verifiedPhone && <span className="text-gray-600"> · WhatsApp verificado {c.verifiedPhone}</span>}
          </p>
          {c.posibleRepetida.length > 0 && (
            <p className="m-0 text-sm text-amber-900 rounded-[10px] bg-amber-50 p-3">
              <strong className="font-semibold">Posible repetida</strong> · {motivosText(c.posibleRepetida)} con{' '}
              {c.posibleRepetida.map((r, i) => (
                <span key={`${r.motivo}-${r.otraId}`}>
                  {i > 0 && ', '}
                  <a href={`${BASE}/${r.otraId}`} className="font-medium underline underline-offset-2">{r.otraName}</a>
                </span>
              ))}
            </p>
          )}
          <div className="flex gap-2 flex-wrap items-center">
            {([7, 15, 30] as const).map((d) => (
              <button key={d} type="button" disabled={busy} onClick={() => patch(c.id, { action: 'extendTrial', days: d }, `Prueba extendida ${d} días.`)} className={btn}>Extender +{d}</button>
            ))}
          </div>
          <div className="flex gap-2 flex-wrap items-center">
            <label className="flex items-center gap-2 text-sm text-gray-900">
              Cupo
              <input type="number" min={1} step={1} inputMode="numeric" value={convertQuota} onChange={(e) => setConvertQuota(Math.max(1, Math.floor(Number(e.target.value)) || 1))} className={`${fieldClass} !w-20`} />
            </label>
            <button type="button" disabled={busy} onClick={() => patch(c.id, { action: 'convert', maxProjects: convertQuota }, 'Empresa pasada a cliente.')} className={btnMain}>Pasar a cliente</button>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Cupo de proyectos" />
        <div className="flex items-center gap-3 flex-wrap">
          <div className="inline-flex items-center rounded-[10px] border border-gray-300 bg-white">
            <button type="button" aria-label="Restar un proyecto al cupo" disabled={quota <= minQuota} onClick={() => setQuota((q) => Math.max(minQuota, q - 1))} className="w-11 h-11 sm:w-10 sm:h-10 text-lg text-gray-900 disabled:text-gray-400">−</button>
            <output aria-label="Cupo" className="min-w-12 text-center text-base font-semibold tabular-nums text-gray-900">{quota}</output>
            <button type="button" aria-label="Sumar un proyecto al cupo" onClick={() => setQuota((q) => q + 1)} className="w-11 h-11 sm:w-10 sm:h-10 text-lg text-gray-900">+</button>
          </div>
          <span className="text-sm text-gray-600">Usa {c.projectCount} de {pending ? quota : c.maxProjects}</span>
          {pending ? (
            <button type="button" disabled={busy} onClick={() => patch(c.id, { action: 'approve', maxProjects: quota }, 'Empresa aprobada.')} className={btnMain}>Aprobar con cupo {quota}</button>
          ) : (
            <button type="button" disabled={busy || quota === c.maxProjects} onClick={() => patch(c.id, { action: 'setQuota', maxProjects: quota }, 'Cupo actualizado.')} className={btnMain}>Guardar</button>
          )}
        </div>
        {c.quotaRequest && (
          <div className="flex flex-col gap-2 rounded-[10px] bg-amber-50 p-3">
            <p className="m-0 text-sm text-gray-900">
              <strong className="font-semibold">{c.quotaRequest.tipo === 'pasar_a_cliente' ? 'Quiere pasar a cliente' : `Pide ${plural(c.quotaRequest.requestedMax, 'proyecto', 'proyectos')}`}</strong>
              {c.quotaRequest.note && <> · «{c.quotaRequest.note}»</>}
              <span className="text-gray-600"> · {fmtDate(c.quotaRequest.createdAt)}</span>
            </p>
            <div className="flex gap-2 flex-wrap">
              <button type="button" disabled={busy} onClick={() => { const pasar = c.quotaRequest!.tipo === 'pasar_a_cliente'; setQuotaDraft(null); void resolveQuotaRequest(c.quotaRequest!.id, 'approve', pasar ? Math.max(1, quota) : undefined); }} className={btnMain}>{c.quotaRequest.tipo === 'pasar_a_cliente' ? `Pasar a cliente con cupo ${Math.max(1, quota)}` : 'Aprobar'}</button>
              <button type="button" disabled={busy} onClick={() => resolveQuotaRequest(c.quotaRequest!.id, 'dismiss')} className={btn}>Descartar</button>
            </div>
          </div>
        )}
      </Card>

      <Card padded={false} className="overflow-hidden">
        <div className="px-5 pt-5 pb-3"><CardHeader title={`Proyectos · ${c.projects.length}`} /></div>
        <ResponsiveTable
          rows={c.projects}
          rowKey={(p) => p.id}
          empty={<p className="m-0 px-5 pb-5 text-sm text-gray-600">Todavía no creó ningún proyecto.</p>}
          columns={[
            { key: 'name', header: 'Proyecto', cell: (p) => <span className="flex items-center gap-2 flex-wrap"><span className="font-medium">{p.name}</span>{!p.published && <Badge>Borrador</Badge>}</span> },
            { key: 'leads', header: `Consultas ${days} d`, cell: (p) => <span>{p.leads}{p.uncontacted > 0 && <span className="text-amber-800 font-medium"> · {p.uncontacted} sin contactar</span>}</span> },
            { key: 'site', header: 'Sitio', cell: (p) => p.published ? <a href={`/proyecto/${p.slug}`} target="_blank" rel="noopener noreferrer" className={linkBtn}>Ver sitio ↗</a> : <span className="text-gray-500">—</span> },
            { key: 'move', header: '', className: 'text-right', cell: (p) => <button type="button" onClick={() => { setMovingProject(movingProject === p.id ? null : p.id); setMoveTarget(''); }} className={linkBtn}>Mover</button> },
          ]}
          card={(p) => (
            <div className="mx-5 rounded-[10px] border border-gray-200 p-3 flex flex-col gap-1">
              <span className="flex items-center gap-2 flex-wrap"><span className="text-sm font-medium text-gray-900">{p.name}</span>{!p.published && <Badge>Borrador</Badge>}</span>
              <span className="text-[13px] text-gray-600">{plural(p.leads, 'consulta', 'consultas')} · {days} d{p.uncontacted > 0 && <span className="text-amber-800 font-medium"> · {p.uncontacted} sin contactar</span>}</span>
              <span className="flex gap-3 flex-wrap">
                {p.published && <a href={`/proyecto/${p.slug}`} target="_blank" rel="noopener noreferrer" className={linkBtn}>Ver sitio ↗</a>}
                <button type="button" onClick={() => { setMovingProject(movingProject === p.id ? null : p.id); setMoveTarget(''); }} className={linkBtn}>Mover</button>
              </span>
            </div>
          )}
        />
        {moving && (
          <form onSubmit={(e) => { e.preventDefault(); void moveProject(moving); }} className="m-5 mt-3 flex items-center gap-2 flex-wrap rounded-[10px] bg-gray-50 p-3">
            <span className="text-sm text-gray-900 basis-full">Pasar <strong className="font-semibold">{moving.name}</strong> a otra empresa</span>
            <select value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)} required aria-label={`Empresa de destino de ${moving.name}`} className={`${selectClass} flex-1 min-w-[200px]`}>
              <option value="" disabled>Elegí la empresa</option>
              {all.filter((x) => x.status !== 'blocked' && x.id !== c.id).slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).map((x) => (
                <option key={x.id} value={x.id}>{x.name}{x.status === 'pending' ? ' (pendiente)' : ''}</option>
              ))}
            </select>
            <button type="submit" disabled={busy || !moveTarget} className={btnMain}>Pasar</button>
            <button type="button" onClick={() => setMovingProject(null)} className={btn}>Cancelar</button>
          </form>
        )}
      </Card>

      <Card padded={false} className="overflow-hidden">
        <div className="px-5 pt-5 pb-3"><CardHeader title={`Personas · ${members.length}`} /></div>
        <ResponsiveTable
          rows={members}
          rowKey={(m) => m.id}
          empty={c.invitations.length === 0 ? <p className="m-0 px-5 pb-3 text-sm text-gray-600">Todavía no hay nadie. Sumá a alguien abajo.</p> : null}
          columns={[
            { key: 'who', header: 'Persona', cell: (m) => <PersonCell m={m} /> },
            { key: 'seen', header: 'Último ingreso', cell: (m) => <span className="text-gray-600">{lastSeen(m.lastSignInAt)}</span> },
            { key: 'role', header: 'Rol', cell: (m) => <RoleSelect m={m} busy={busy} onChange={changeRole} /> },
            { key: 'rm', header: '', className: 'text-right', cell: (m) => <button type="button" disabled={busy} onClick={() => removeMember(m, c.name)} className={dangerBtn}>Sacar</button> },
          ]}
          card={(m) => (
            <div className="mx-5 rounded-[10px] border border-gray-200 p-3 flex flex-col gap-2">
              <PersonCell m={m} />
              <span className="text-[13px] text-gray-600">Último ingreso: {lastSeen(m.lastSignInAt)}</span>
              <RoleSelect m={m} busy={busy} onChange={changeRole} full />
              <button type="button" disabled={busy} onClick={() => removeMember(m, c.name)} className={`${dangerBtn} self-start`}>Sacar</button>
            </div>
          )}
        />
        {c.invitations.length > 0 && (
          <ul className="m-0 mx-5 mb-3 p-0 list-none flex flex-col divide-y divide-gray-100">
            {c.invitations.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 flex-wrap py-2 text-sm text-gray-900">
                <span className="min-w-0 break-words">
                  <span className="font-medium">{i.email}</span>
                  <span className="text-gray-600"> · {roleLabel(i.role)} · invitación pendiente desde el {fmtDate(i.createdAt)}</span>
                </span>
                <button type="button" disabled={busy} onClick={() => cancelInvitation(i.id, i.email)} className={dangerBtn}>Cancelar</button>
              </li>
            ))}
          </ul>
        )}
        <form className="px-5 pb-5 pt-1 flex flex-col gap-2" aria-label={`Agregar persona a ${c.name}`} onSubmit={(e) => { e.preventDefault(); void addPerson(); }}>
          <div className="flex gap-2 flex-wrap">
            <input type="email" required placeholder="mail@ejemplo.com" value={addEmail} onChange={(e) => setAddEmail(e.target.value)} aria-label={`Mail de la persona a agregar a ${c.name}`} className={`${fieldClass} flex-1 min-w-[200px]`} />
            <select value={addRole} onChange={(e) => isCompanyRole(e.target.value) && setAddRole(e.target.value)} aria-label={`Rol de la persona a agregar a ${c.name}`} className={`${selectClass} max-sm:flex-1 sm:!w-auto`}>
              {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
            </select>
            <button type="submit" disabled={busy || !addEmail.trim()} className={btnMain}>Invitar</button>
          </div>
          <p className="m-0 text-xs text-gray-500">Si ya tiene cuenta entra directo; si no, le llega una invitación por mail.</p>
        </form>
      </Card>

      <Card>
        <CardHeader title="Notas internas" />
        <form className="flex flex-col gap-2" aria-label={`Notas internas de ${c.name}`} onSubmit={(e) => { e.preventDefault(); void saveNotes(); }}>
          <div className="grid gap-2 sm:grid-cols-3">
            <input type="text" maxLength={120} placeholder="Nombre de contacto" value={draft.contactName} onChange={(e) => setDraft((d) => ({ ...d, contactName: e.target.value }))} aria-label={`Nombre de contacto de ${c.name}`} className={fieldClass} />
            <input type="email" maxLength={200} placeholder="Mail de contacto" value={draft.contactEmail} onChange={(e) => setDraft((d) => ({ ...d, contactEmail: e.target.value }))} aria-label={`Mail de contacto de ${c.name}`} className={fieldClass} />
            <input type="tel" maxLength={50} placeholder="Teléfono de contacto" value={draft.contactPhone} onChange={(e) => setDraft((d) => ({ ...d, contactPhone: e.target.value }))} aria-label={`Teléfono de contacto de ${c.name}`} className={fieldClass} />
          </div>
          <textarea rows={4} maxLength={4000} placeholder="Notas" value={draft.notes} onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} aria-label={`Notas internas de ${c.name}`} className={`${fieldClass} py-2.5 resize-y`} />
          <div className="flex items-center gap-3 flex-wrap">
            <button type="submit" disabled={busy || !dirty} className={btnMain}>Guardar</button>
            <span className="text-xs text-gray-500">Solo las ves vos.</span>
          </div>
        </form>
      </Card>
    </div>
  );
}

function PersonCell({ m }: { m: Person }) {
  return (
    <span className="flex items-center gap-2.5 min-w-0">
      <Avatar name={m.displayName} email={m.email} />
      <span className="min-w-0 flex flex-col">
        <span className="text-sm font-medium text-gray-900 truncate">{m.displayName ?? m.email ?? 'Sin nombre'}</span>
        {m.displayName && m.email && <span className="text-xs text-gray-600 truncate">{m.email}</span>}
      </span>
    </span>
  );
}

function RoleSelect({ m, busy, onChange, full = false }: { m: Person; busy: boolean; onChange: (m: Person, r: CompanyRole) => void; full?: boolean }) {
  return (
    <select
      value={m.company?.role ?? ''} disabled={busy}
      onChange={(e) => isCompanyRole(e.target.value) && onChange(m, e.target.value)}
      aria-label={`Rol de ${m.email ?? m.displayName ?? 'esta persona'}`}
      className={`${selectClass} ${full ? '' : '!w-auto'}`}
    >
      {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
    </select>
  );
}

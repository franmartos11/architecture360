'use client';

import { useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import QuotaRequestForm from '@/components/admin/QuotaRequestForm';
import Dialog from '@/components/ui/Dialog';
import InviteDialog from './InviteDialog';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import ResponsiveTable from '@/components/admin/ResponsiveTable';
import { Avatar, Badge, Card, CardHeader, ProgressBar, screenLeadClass, btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import { COMPANY_ROLES, COMPANY_ROLE_LABELS, isCompanyRole, type CompanyRole } from '@/lib/company-roles';
import { formatRelativeTime } from '@/lib/relativeTime';
import type { EmpresaData, EmpresaMember } from '@/lib/company/empresa-data';
import { useNow, useStaleReload } from '@/lib/use-stale-reload';

type Member = EmpresaMember;

const btnMain = `${btnPrimary} !min-h-[44px] sm:!min-h-10 !px-4`;
const btn = `${btnSecondary} !min-h-[44px] sm:!min-h-10 !px-4`;
// Acciones de cada fila: discretas (no todo en rojo); el rojo queda para el hover y la confirmación.
const quietBtn = 'inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-medium text-gray-600 hover:text-red-700 hover:underline disabled:opacity-40 disabled:hover:text-gray-600 disabled:hover:no-underline';
const softBtn = 'inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-medium text-gray-600 hover:text-gray-900 hover:underline disabled:opacity-40';
const selectClass = `${fieldClass} !min-h-[44px] sm:!min-h-10`;
const labelClass = 'flex flex-col gap-1.5 text-[13px] font-medium text-gray-700';

const memberName = (m: Member) => m.displayName ?? m.email ?? 'Sin nombre';

// Personas: administradores, después gestores, después editores; dentro de cada rol, por nombre.
const ROLE_ORDER: Record<CompanyRole, number> = { administrador: 0, gestor: 1, editor: 2 };
const sortMembers = (ms: Member[]) => [...ms].sort((a, b) =>
  ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || memberName(a).localeCompare(memberName(b), 'es', { sensitivity: 'base' }));
const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Desde cuántas personas aparece el buscador. */
const BUSCAR_DESDE = 7;
const lastSeenAt = (iso: string | null, now: Date) => (iso ? formatRelativeTime(iso, 'es', now.getTime()) : 'Nunca entró');

// El servidor entrega la ficha ya armada (initialData); acá solo se vuelve a pedir
// después de cada cambio (renombrar, invitar, cambiar un rol, sacar a alguien) o al
// volver con atrás/adelante a una página vieja (renderedAt: cuándo la armó el servidor).
export default function EmpresaView({ initialData, initialError = null, renderedAt, meId = null }: {
  initialData: EmpresaData | null; initialError?: string | null; renderedAt?: number;
  /** Quien mira: su fila dice "Vos" y sacarse o bajarse el rol avisa distinto. */
  meId?: string | null;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<EmpresaData | null>(initialData);
  const [loadError, setLoadError] = useState(initialError ?? '');
  const [name, setName] = useState(initialData?.company.name ?? '');
  const [inviting, setInviting] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  // "Hace 3 horas" con la hora del servidor en el primer render: la hidratación coincide.
  const now = useNow(renderedAt);
  const lastSeen = (iso: string | null) => lastSeenAt(iso, now);

  const load = () => {
    fetch('/api/admin/empresa')
      .then((res) => {
        if (res.status === 401) { window.location.href = '/admin/login'; throw new Error('401'); }
        if (res.status === 404) { window.location.href = '/admin/acceso'; throw new Error('404'); }
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((d: EmpresaData) => {
        setData(d);
        setName(d.company.name);
        setLoadError('');
      })
      .catch((err) => {
        if (err?.message === '401' || err?.message === '404') return;
        console.error(err);
        setLoadError('No se pudo cargar tu empresa. Probá de nuevo en un rato.');
      });
  };

  useStaleReload(renderedAt, load);

  // Una sola función para todos los gestos: manda, avisa con el error del servidor y recarga.
  const act = async (url: string, init: RequestInit, okMessage: string, failMessage: string) => {
    setBusy(true);
    try {
      const res = await fetch(url, init);
      if (res.ok) {
        toast(okMessage);
        load();
        return true;
      }
      const body = await res.json().catch(() => ({}));
      toast(body.error ?? failMessage, 'error');
      return false;
    } catch {
      toast(failMessage, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const rename = (e: React.FormEvent) => {
    e.preventDefault();
    return act('/api/admin/empresa', json('PATCH', { name }), 'Nombre actualizado.', 'No se pudo cambiar el nombre.');
  };

  // Quien deja de atender consultas (lo sacan o pasa a editor) y tiene abiertas: se elige qué hacer con ellas.
  const [dejaConsultas, setDejaConsultas] = useState<{ member: Member; mode: 'sacar' | 'editor' } | null>(null);
  const abiertasDe = (m: Member) => data?.cargas?.[m.userId]?.abiertas ?? 0;

  const changeRole = async (m: Member, role: CompanyRole) => {
    if (role === m.role) return;
    if (role === 'editor' && abiertasDe(m) > 0) { setDejaConsultas({ member: m, mode: 'editor' }); return; }
    const ok = await confirm({
      title: m.userId === meId ? 'Cambiar tu rol' : `Cambiar el rol de ${memberName(m)}`,
      message: roleChangeText(m, role, m.userId === meId),
      confirmLabel: `Pasar a ${COMPANY_ROLE_LABELS[role].toLowerCase()}`,
      danger: m.userId === meId,
    });
    if (!ok) return;
    return act(`/api/admin/empresa/miembros/${m.userId}`, json('PATCH', { role }), 'Rol actualizado.', 'No se pudo cambiar el rol.');
  };

  const removeMember = async (m: Member) => {
    if (abiertasDe(m) > 0) { setDejaConsultas({ member: m, mode: 'sacar' }); return; }
    const yo = m.userId === meId;
    const ok = await confirm({
      title: yo ? 'Salir de la empresa' : 'Sacar de la empresa',
      message: yo
        ? `Vas a salir de ${data?.company.name ?? 'la empresa'} y perder el acceso a sus proyectos. Para volver, alguien te tiene que invitar.`
        : `¿Sacar a ${memberName(m)}? Deja de tener acceso a los proyectos de la empresa.`,
      confirmLabel: yo ? 'Salir' : 'Sacar',
      danger: true,
    });
    if (!ok) return;
    return act(`/api/admin/empresa/miembros/${m.userId}`, { method: 'DELETE' }, yo ? 'Saliste de la empresa.' : 'Miembro eliminado.', 'No se pudo sacar al miembro.');
  };

  // Después de elegir qué hacer con sus consultas.
  const confirmarDejaConsultas = async (target: string) => {
    if (!dejaConsultas) return;
    const { member: m, mode } = dejaConsultas;
    const n = abiertasDe(m);
    const destino = target === 'sin' ? 'quedaron sin asignar' : `pasaron a ${memberName(data?.members.find((x) => x.userId === target) ?? m)}`;
    const okMsg = `${mode === 'sacar' ? (m.userId === meId ? 'Saliste de la empresa' : `${memberName(m)} ya no está en la empresa`) : `${memberName(m)} ahora es editor`}. ${n === 1 ? 'Su consulta' : `Sus ${n} consultas`} ${destino}.`;
    const ok = mode === 'sacar'
      ? await act(`/api/admin/empresa/miembros/${m.userId}?reasignar=${encodeURIComponent(target)}`, { method: 'DELETE' }, okMsg, 'No se pudo sacar al miembro.')
      : await act(`/api/admin/empresa/miembros/${m.userId}`, json('PATCH', { role: 'editor', reasignar: target }), okMsg, 'No se pudo cambiar el rol.');
    if (ok) setDejaConsultas(null);
  };

  const revoke = (id: string) =>
    act(`/api/admin/empresa/invitaciones/${id}`, { method: 'DELETE' }, 'Invitación revocada.', 'No se pudo revocar la invitación.');

  const resend = (id: string) =>
    act(`/api/admin/empresa/invitaciones/${id}`, { method: 'POST' }, 'Invitación reenviada.', 'No se pudo reenviar la invitación.');

  const isAdmin = data?.role === 'administrador';
  // El único administrador no puede sacarse ni bajarse el rol (la empresa se quedaría sin nadie que la maneje).
  const adminCount = data?.members.filter((m) => m.role === 'administrador').length ?? 0;
  const isLastAdmin = (m: Member) => m.role === 'administrador' && adminCount <= 1;
  const ventas = data?.members.filter((m) => m.role !== 'editor') ?? [];

  // Reparto de consultas: guarda solo al tocar, se ve al instante y vuelve atrás si falla.
  const [repartoBusy, setRepartoBusy] = useState(false);
  const guardarReparto = async (cambios: { activo?: boolean; reciben?: string[] }) => {
    if (!data?.reparto) return;
    const antes = data.reparto;
    setData((d) => (d && d.reparto ? { ...d, reparto: { ...d.reparto, ...cambios } } : d));
    setRepartoBusy(true);
    try {
      const res = await fetch('/api/admin/empresa/reparto', json('PATCH', cambios));
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'No se pudo guardar el reparto.');
      setData((d) => (d ? { ...d, reparto: body } : d));
    } catch (e) {
      setData((d) => (d ? { ...d, reparto: antes } : d));
      toast(e instanceof Error ? e.message : 'No se pudo guardar el reparto.', 'error');
    } finally {
      setRepartoBusy(false);
    }
  };

  const roleSelect = (m: Member) => (
    <span className="flex flex-col gap-1">
      <select
        value={m.role}
        disabled={busy || isLastAdmin(m)}
        aria-label={`Rol de ${m.email ?? m.displayName ?? 'miembro'}`}
        aria-describedby={isLastAdmin(m) ? `unico-admin-${m.userId}` : undefined}
        onChange={(e) => isCompanyRole(e.target.value) && void changeRole(m, e.target.value)}
        className={`${selectClass} !w-auto min-w-[150px] disabled:opacity-70`}
      >
        {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
      </select>
      {isLastAdmin(m) && <span id={`unico-admin-${m.userId}`} className="text-xs text-gray-600">Único administrador</span>}
    </span>
  );

  // Botón directo en vez de menú: el menú flotante quedaría recortado por el scroll horizontal de la tabla.
  const memberMenu = (m: Member) => (
    <button
      type="button" disabled={busy || isLastAdmin(m)} onClick={() => void removeMember(m)} className={quietBtn}
      aria-label={m.userId === meId ? 'Salir de la empresa' : `Sacar a ${memberName(m)} de la empresa`}
      title={isLastAdmin(m) ? 'Es el único administrador: primero hacé administrador a otra persona.' : undefined}
    >
      {m.userId === meId ? 'Salir' : 'Sacar'}
    </button>
  );

  const person = (m: Member) => (
    <span className="flex items-center gap-3 min-w-0">
      <Avatar name={m.displayName} email={m.email} size={32} />
      <span className="flex flex-col min-w-0">
        <span className="flex items-center gap-1.5 min-w-0">
          <span className="text-sm font-medium text-gray-900 truncate">{memberName(m)}</span>
          {m.userId === meId && <Badge tone="dark">Vos</Badge>}
        </span>
        {m.displayName && m.email && <span className="text-[13px] text-gray-600 truncate">{m.email}</span>}
        <span className={`text-xs ${m.lastSignInAt ? 'text-gray-500' : 'text-amber-800'}`}>{m.lastSignInAt ? `Entró ${lastSeen(m.lastSignInAt)}` : 'Nunca entró'}</span>
      </span>
    </span>
  );

  // Consultas de cada uno (administradores y gestores), con link a Consultas filtrado por esa persona;
  // debajo, para el administrador, si le entran las nuevas del reparto.
  const cargaCell = (m: Member) => {
    if (m.role === 'editor') return <span className="text-[13px] text-gray-500">No atiende</span>;
    const c = data?.cargas?.[m.userId];
    return (
      <span className="flex flex-col items-start gap-1">
        {c ? (
          <span className="flex items-center gap-2 flex-wrap">
            <Link href={`/admin/consultas?responsable=${encodeURIComponent(m.userId)}`} className="text-sm font-medium text-gray-900 underline underline-offset-2 hover:text-brand-700">
              {c.abiertas === 1 ? '1 abierta' : `${c.abiertas} abiertas`}
            </Link>
            {c.sinResponder > 0 && <Badge tone="new">{c.sinResponder} sin responder</Badge>}
          </span>
        ) : <span className="text-[13px] text-gray-500">Ninguna abierta</span>}
        {isAdmin && recibe(m)}
      </span>
    );
  };

  // Si le toca recibir consultas nuevas en el reparto (solo administradores y gestores).
  const recibe = (m: Member) => {
    const rep = data?.reparto;
    if (!rep) return null;
    const on = rep.reciben.includes(m.userId);
    return (
      <span className="flex items-center gap-x-2 gap-y-1 flex-wrap min-h-[36px] sm:min-h-0">
        <label className="flex items-center gap-1.5 text-[13px] text-gray-700 whitespace-nowrap cursor-pointer">
          <input
            type="checkbox" checked={on} disabled={repartoBusy} aria-label={`${memberName(m)} recibe consultas`}
            onChange={() => void guardarReparto({ reciben: ventas.map((v) => v.userId).filter((id) => (id === m.userId ? !on : rep.reciben.includes(id))) })}
            className="size-4 accent-gray-900"
          />
          Recibe nuevas
        </label>
        {rep.activo && rep.siguiente === m.userId && <Badge tone="new">Le toca</Badge>}
      </span>
    );
  };

  const full = data ? data.company.projectCount >= data.company.maxProjects : false;
  const conBuscador = (data?.members.length ?? 0) >= BUSCAR_DESDE;
  const qn = sinAcentos(q.trim());
  const rows = sortMembers(data?.members ?? []).filter((m) =>
    !conBuscador || !qn || sinAcentos(`${m.displayName ?? ''} ${m.email ?? ''}`).includes(qn));

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F5F3EE]">
      <main className="max-w-[1240px] mx-auto px-4 py-6 sm:px-8 sm:py-8 flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h1 className="sr-only">Equipo</h1>
          {data && <p className={screenLeadClass}>Quién trabaja en {data.company.name} y cuánto cupo te queda</p>}
        </div>

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px] items-start">
            <div className="flex flex-col gap-5 min-w-0">
              <Card padded={false} className="overflow-hidden">
                <div className="p-5 pb-3 flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex flex-col gap-1 min-w-0 flex-1 basis-[260px]">
                    <h2 className="m-0 text-[15px] font-semibold text-gray-900">Personas</h2>
                    <p className="m-0 text-[13px] text-gray-600">
                      Los administradores manejan el equipo y el cupo. Los gestores atienden las consultas. Los editores cargan proyectos.
                    </p>
                  </div>
                  {isAdmin && (
                    <button type="button" onClick={() => setInviting(true)} className={btnMain}>
                      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
                      Invitar
                    </button>
                  )}
                </div>
                {conBuscador && (
                  <div className="px-5 pb-3">
                    <label className="relative block max-w-[360px]">
                      <span className="sr-only">Buscar persona</span>
                      <svg aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o mail" className={`${selectClass} !pl-9`} />
                    </label>
                  </div>
                )}
                <ResponsiveTable
                  rows={rows}
                  empty={<p className="m-0 px-5 pb-5 text-sm text-gray-600">Nadie coincide con «{q.trim()}».</p>}
                  rowKey={(m) => m.userId}
                  columns={[
                    { key: 'person', header: 'Persona', cell: person },
                    ...(data.cargas ? [{ key: 'consultas', header: 'Consultas', cell: cargaCell }] : []),
                    { key: 'role', header: 'Rol', cell: (m: Member) => (isAdmin ? roleSelect(m) : <Badge>{COMPANY_ROLE_LABELS[m.role]}</Badge>) },
                    ...(isAdmin ? [{ key: 'actions', header: <span className="sr-only">Acciones</span>, className: 'text-right', cell: memberMenu }] : []),
                  ]}
                  card={(m) => (
                    <div className="mx-5 rounded-[10px] border border-gray-200 p-3 flex flex-col gap-2.5">
                      <div className="flex items-start justify-between gap-2">
                        {person(m)}
                        {isAdmin && memberMenu(m)}
                      </div>
                      {data.cargas && <div className="flex items-start gap-2 text-[13px] text-gray-600"><span className="shrink-0 leading-5">Consultas:</span>{cargaCell(m)}</div>}
                      {isAdmin ? roleSelect(m) : <span><Badge>{COMPANY_ROLE_LABELS[m.role]}</Badge></span>}
                    </div>
                  )}
                />
                <div className="h-5 sm:hidden" />

              </Card>

              {isAdmin && data.invitations.length > 0 && (
                <Card padded={false} className="overflow-hidden">
                  <div className="p-5 pb-2"><CardHeader title={`Invitaciones pendientes · ${data.invitations.length}`} /></div>
                  <ul className="m-0 p-0 list-none">
                    {data.invitations.map((inv) => (
                      <li key={inv.id} className="px-5 py-3 border-t border-gray-100 first:border-t-0 flex items-center gap-x-3 gap-y-1 flex-wrap">
                        <span className="flex-1 min-w-[200px] flex flex-col gap-1">
                          <span className="text-sm text-gray-900 break-all">{inv.email}</span>
                          <span className="flex items-center gap-2 text-[13px] text-gray-600">
                            <Badge tone="warn">{COMPANY_ROLE_LABELS[inv.role]}</Badge>
                            Enviada {lastSeen(inv.createdAt)}
                          </span>
                        </span>
                        <span className="flex items-center -mx-2">
                          <button type="button" disabled={busy} onClick={() => resend(inv.id)} aria-label={`Reenviar la invitación a ${inv.email}`} className={softBtn}>Reenviar</button>
                          <button type="button" disabled={busy} onClick={() => revoke(inv.id)} aria-label={`Revocar la invitación a ${inv.email}`} className={quietBtn}>Revocar</button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>

            <div className="flex flex-col gap-5 min-w-0">
              <Card className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <h2 className="m-0 text-[15px] font-semibold text-gray-900">Cupo de proyectos</h2>
                  {full ? <Badge tone="warn" dot>Lleno</Badge> : <Badge tone="ok" dot>{data.company.maxProjects - data.company.projectCount} disponibles</Badge>}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-[28px] leading-none font-semibold text-gray-900">{data.company.projectCount} de {data.company.maxProjects}</span>
                  <span className="text-sm text-gray-600">proyectos usados</span>
                </div>
                <ProgressBar value={data.company.projectCount} max={data.company.maxProjects} tone={full ? 'warn' : 'default'} />
                {isAdmin && data.company.status === 'approved' && (
                  <>
                    {full && <p className="m-0 text-sm text-gray-600">Para publicar otro proyecto pedí más cupo. Lo revisa el equipo de la plataforma.</p>}
                    <div className="border-t border-gray-100 pt-4">
                      <QuotaRequestForm maxProjects={data.company.maxProjects} />
                    </div>
                  </>
                )}
              </Card>

              {data.reparto ? (
                <RepartoCard
                  reparto={data.reparto} members={data.members} isAdmin={isAdmin} busy={repartoBusy}
                  onChange={guardarReparto}
                />
              ) : isAdmin && (
                <Card className="flex flex-col gap-1.5">
                  <h2 className="m-0 text-[15px] font-semibold text-gray-900">Reparto de consultas</h2>
                  <p className="m-0 text-[13px] text-gray-600">Falta actualizar la base para usar el reparto automático.</p>
                </Card>
              )}

              <Card className="flex flex-col gap-4">
                <h2 className="m-0 text-[15px] font-semibold text-gray-900">Empresa</h2>
                {isAdmin ? (
                  <form onSubmit={rename} className="flex flex-col gap-3">
                    <label className={labelClass}>
                      Nombre visible
                      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required className={selectClass} />
                      <span className="text-xs font-normal text-gray-600">Lo ven las personas que consultan en tus sitios.</span>
                    </label>
                    <div>
                      <button type="submit" disabled={busy || !name.trim() || name.trim() === data.company.name} className={btn}>Guardar</button>
                    </div>
                  </form>
                ) : (
                  <p className="m-0 text-sm text-gray-900">{data.company.name}</p>
                )}
              </Card>
            </div>
          </div>
        )}
      </main>
      {inviting && data && (
        <InviteDialog companyName={data.company.name} onClose={() => setInviting(false)} onInvited={load} />
      )}
      {dejaConsultas && data && (
        <DejaConsultasDialog
          key={dejaConsultas.member.userId + dejaConsultas.mode}
          member={dejaConsultas.member} mode={dejaConsultas.mode} yo={dejaConsultas.member.userId === meId}
          carga={data.cargas?.[dejaConsultas.member.userId] ?? { abiertas: 0, sinResponder: 0 }}
          otros={ventas.filter((v) => v.userId !== dejaConsultas.member.userId)}
          companyName={data.company.name} busy={busy}
          onCancel={() => setDejaConsultas(null)} onConfirm={(t) => void confirmarDejaConsultas(t)}
        />
      )}
    </div>
  );
}

/** Qué cambia con el rol nuevo, para la confirmación. */
function roleChangeText(m: Member, role: CompanyRole, yo: boolean): string {
  const quien = memberName(m);
  if (role === 'administrador') return `${quien} va a poder manejar el equipo, el cupo y todos los proyectos.`;
  if (yo) {
    return role === 'gestor'
      ? 'Vas a dejar de ser administrador: ya no vas a poder manejar el equipo ni el cupo.'
      : 'Vas a dejar de ser administrador y de ver las consultas: solo vas a poder cargar proyectos.';
  }
  if (role === 'editor') return `${quien} va a dejar de ver las consultas: solo va a poder cargar proyectos.`;
  return m.role === 'administrador'
    ? `${quien} va a dejar de manejar el equipo y el cupo; sigue atendiendo consultas.`
    : `${quien} va a poder ver y atender las consultas.`;
}

/**
 * Sacar a alguien (o pasarlo a editor) que tiene consultas abiertas: antes se
 * elige qué hacer con ellas, para que no queden a nombre de quien ya no las ve.
 */
function DejaConsultasDialog({ member, mode, yo, carga, otros, companyName, busy, onCancel, onConfirm }: {
  member: Member; mode: 'sacar' | 'editor'; yo: boolean; carga: { abiertas: number; sinResponder: number };
  otros: Member[]; companyName: string; busy: boolean;
  onCancel: () => void; onConfirm: (target: string) => void;
}) {
  const [opcion, setOpcion] = useState<'pasar' | 'sin'>(otros.length ? 'pasar' : 'sin');
  const [a, setA] = useState(otros[0]?.userId ?? '');
  const nombre = yo ? 'Vos' : memberName(member);
  const title = mode === 'sacar' ? (yo ? 'Salir de la empresa' : `Sacar a ${memberName(member)}`) : (yo ? 'Pasarte a editor' : `Pasar a ${memberName(member)} a editor`);
  const radio = 'flex items-start gap-3 min-h-[44px] py-2 cursor-pointer';
  return (
    <Dialog
      open onClose={onCancel} title={title} size="sm" role="alertdialog"
      footer={(
        <>
          <button type="button" onClick={onCancel} className={btn}>Cancelar</button>
          <button
            type="button" disabled={busy || (opcion === 'pasar' && !a)} onClick={() => onConfirm(opcion === 'pasar' ? a : 'sin')}
            className={`${btnMain} ${mode === 'sacar' ? '!bg-red-700 hover:!bg-red-800' : ''}`}
          >
            {mode === 'sacar' ? (yo ? 'Salir' : 'Sacar') : 'Pasar a editor'}
          </button>
        </>
      )}
    >
      <div className="flex flex-col gap-4">
        {mode === 'sacar' && yo && (
          <p className="m-0 text-sm text-red-800">Vas a perder el acceso a {companyName} y a sus proyectos. Para volver, alguien te tiene que invitar.</p>
        )}
        <p className="m-0 text-sm text-gray-700">
          {nombre} {yo ? 'tenés' : 'tiene'} <b className="font-semibold text-gray-900">{carga.abiertas === 1 ? '1 consulta abierta' : `${carga.abiertas} consultas abiertas`}</b>
          {carga.sinResponder > 0 ? ` (${carga.sinResponder} sin responder)` : ''}. ¿Qué hacemos con {carga.abiertas === 1 ? 'ella' : 'ellas'}?
        </p>
        <fieldset className="m-0 p-0 border-0 flex flex-col">
          <legend className="sr-only">Qué hacer con sus consultas</legend>
          {otros.length > 0 && (
            <label className={radio}>
              <input type="radio" name="destino" checked={opcion === 'pasar'} onChange={() => setOpcion('pasar')} className="mt-1 size-4 accent-gray-900" />
              <span className="flex-1 flex flex-col gap-2">
                <span className="text-sm text-gray-900">Pasarlas a</span>
                <select aria-label="Pasarlas a" value={a} onChange={(e) => { setA(e.target.value); setOpcion('pasar'); }} className={selectClass}>
                  {otros.map((o) => <option key={o.userId} value={o.userId}>{memberName(o)}</option>)}
                </select>
              </span>
            </label>
          )}
          <label className={radio}>
            <input type="radio" name="destino" checked={opcion === 'sin'} onChange={() => setOpcion('sin')} className="mt-1 size-4 accent-gray-900" />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm text-gray-900">Dejarlas sin asignar</span>
              <span className="text-[13px] text-gray-600">Quedan en Consultas para que alguien las tome.</span>
            </span>
          </label>
        </fieldset>
      </div>
    </Dialog>
  );
}

/**
 * Reparto automático de consultas: prendido, cada consulta nueva sin responsable
 * se le asigna por turno a quien hace más que no recibe una (lo hace la base).
 * Reciben solo administradores y gestores; los editores no atienden consultas.
 */
function RepartoCard({ reparto, members, isAdmin, busy, onChange }: {
  reparto: NonNullable<EmpresaData['reparto']>;
  members: Member[];
  isAdmin: boolean;
  busy: boolean;
  onChange: (cambios: { activo?: boolean; reciben?: string[] }) => void;
}) {
  const ventas = members.filter((m) => m.role === 'administrador' || m.role === 'gestor');
  const nombre = (id: string | null) => {
    const m = ventas.find((x) => x.userId === id);
    return m ? memberName(m) : null;
  };
  const leToca = reparto.activo ? nombre(reparto.siguiente) : null;

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="m-0 text-[15px] font-semibold text-gray-900">Reparto de consultas</h2>
        {reparto.activo ? <Badge tone="ok" dot>Prendido</Badge> : <Badge>Apagado</Badge>}
      </div>
      <p className="m-0 -mt-2 text-[13px] text-gray-600">
        Cada consulta nueva que llega sin responsable se le asigna, por turno, a quien hace más tiempo que no recibe una.
      </p>

      {isAdmin ? (
        <>
          <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">
            <input
              type="checkbox" role="switch" checked={reparto.activo} disabled={busy}
              onChange={(e) => onChange({ activo: e.target.checked })}
              className="size-5 accent-gray-900"
            />
            <span className="text-sm font-medium text-gray-900">Repartir automáticamente</span>
          </label>
          <p className="m-0 text-[13px] text-gray-600">
            {reparto.reciben.length
              ? `Reciben: ${reparto.reciben.map(nombre).filter(Boolean).join(', ')}.${leToca ? ` Le toca a ${leToca}.` : ''}`
              : 'Nadie recibe consultas todavía.'}{' '}
            Elegí quién marcando «Recibe nuevas» en Personas.
          </p>
          {reparto.activo && reparto.reciben.length === 0 && (
            <p role="alert" className="m-0 text-[13px] text-amber-800">Elegí al menos una persona: mientras tanto, las consultas llegan sin asignar.</p>
          )}
        </>
      ) : (
        <p className="m-0 text-sm text-gray-900">
          {!reparto.activo
            ? 'Las consultas llegan sin asignar; las reparte un administrador.'
            : reparto.reciben.length
              ? `Reciben: ${reparto.reciben.map(nombre).filter(Boolean).join(', ')}.${leToca ? ` Le toca a ${leToca}.` : ''}`
              : 'Nadie recibe consultas todavía.'}
        </p>
      )}
    </Card>
  );
}

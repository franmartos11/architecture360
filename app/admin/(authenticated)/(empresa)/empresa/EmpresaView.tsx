'use client';

import { useRef, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import QuotaRequestForm from '@/components/admin/QuotaRequestForm';
import ResponsiveTable from '@/components/admin/ResponsiveTable';
import { Avatar, Badge, Card, CardHeader, ProgressBar, screenLeadClass, btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import { COMPANY_ROLES, COMPANY_ROLE_LABELS, isCompanyRole, type CompanyRole } from '@/lib/company-roles';
import { formatRelativeTime } from '@/lib/relativeTime';
import type { EmpresaData, EmpresaMember } from '@/lib/company/empresa-data';
import { useNow, useStaleReload } from '@/lib/use-stale-reload';

type Member = EmpresaMember;

const btnMain = `${btnPrimary} !min-h-[44px] sm:!min-h-10 !px-4`;
const btn = `${btnSecondary} !min-h-[44px] sm:!min-h-10 !px-4`;
const linkBtn = 'inline-flex items-center min-h-[44px] sm:min-h-9 px-2 text-sm font-semibold text-red-700 hover:underline disabled:opacity-60';
const selectClass = `${fieldClass} !min-h-[44px] sm:!min-h-10`;
const labelClass = 'flex flex-col gap-1.5 text-[13px] font-medium text-gray-700';

const memberName = (m: Member) => m.displayName ?? m.email ?? 'Sin nombre';
const lastSeenAt = (iso: string | null, now: Date) => (iso ? formatRelativeTime(iso, 'es', now.getTime()) : 'Nunca entró');

// El servidor entrega la ficha ya armada (initialData); acá solo se vuelve a pedir
// después de cada cambio (renombrar, invitar, cambiar un rol, sacar a alguien) o al
// volver con atrás/adelante a una página vieja (renderedAt: cuándo la armó el servidor).
export default function EmpresaView({ initialData, initialError = null, renderedAt }: { initialData: EmpresaData | null; initialError?: string | null; renderedAt?: number }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<EmpresaData | null>(initialData);
  const [loadError, setLoadError] = useState(initialError ?? '');
  const [name, setName] = useState(initialData?.company.name ?? '');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CompanyRole>('editor');
  const [busy, setBusy] = useState(false);
  const inviteRef = useRef<HTMLInputElement>(null);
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

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await act('/api/admin/empresa/invitaciones', json('POST', { email: inviteEmail, role: inviteRole }), 'Invitación enviada.', 'No se pudo invitar.');
    if (ok) setInviteEmail('');
  };

  const changeRole = (userId: string, role: CompanyRole) =>
    act(`/api/admin/empresa/miembros/${userId}`, json('PATCH', { role }), 'Rol actualizado.', 'No se pudo cambiar el rol.');

  const removeMember = async (m: Member) => {
    const ok = await confirm({
      title: 'Sacar de la empresa',
      message: `¿Sacar a ${m.email ?? m.displayName ?? 'este miembro'} de la empresa?`,
      confirmLabel: 'Sacar',
      danger: true,
    });
    if (!ok) return;
    return act(`/api/admin/empresa/miembros/${m.userId}`, { method: 'DELETE' }, 'Miembro eliminado.', 'No se pudo sacar al miembro.');
  };

  const revoke = (id: string) =>
    act(`/api/admin/empresa/invitaciones/${id}`, { method: 'DELETE' }, 'Invitación revocada.', 'No se pudo revocar la invitación.');

  const isAdmin = data?.role === 'administrador';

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
    <select
      value={m.role}
      disabled={busy}
      aria-label={`Rol de ${m.email ?? m.displayName ?? 'miembro'}`}
      onChange={(e) => isCompanyRole(e.target.value) && changeRole(m.userId, e.target.value)}
      className={`${selectClass} !w-auto min-w-[150px]`}
    >
      {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
    </select>
  );

  // Botón directo en vez de menú: el menú flotante quedaría recortado por el scroll horizontal de la tabla.
  const memberMenu = (m: Member) => (
    <button type="button" disabled={busy} aria-label={`Sacar a ${memberName(m)} de la empresa`} onClick={() => void removeMember(m)} className={linkBtn}>
      Sacar
    </button>
  );

  const person = (m: Member) => (
    <span className="flex items-center gap-3 min-w-0">
      <Avatar name={m.displayName} email={m.email} size={32} />
      <span className="flex flex-col min-w-0">
        <span className="text-sm font-medium text-gray-900 truncate">{memberName(m)}</span>
        {m.displayName && m.email && <span className="text-[13px] text-gray-600 truncate">{m.email}</span>}
      </span>
    </span>
  );

  const full = data ? data.company.projectCount >= data.company.maxProjects : false;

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
                    <button type="button" onClick={() => inviteRef.current?.focus()} className={btnMain}>
                      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
                      Invitar
                    </button>
                  )}
                </div>
                <ResponsiveTable
                  rows={data.members}
                  rowKey={(m) => m.userId}
                  columns={[
                    { key: 'person', header: 'Persona', cell: person },
                    { key: 'seen', header: 'Último ingreso', cell: (m) => <span className={m.lastSignInAt ? '' : 'text-gray-500'}>{lastSeen(m.lastSignInAt)}</span> },
                    { key: 'role', header: 'Rol', cell: (m) => (isAdmin ? roleSelect(m) : <Badge>{COMPANY_ROLE_LABELS[m.role]}</Badge>) },
                    ...(isAdmin ? [{ key: 'actions', header: <span className="sr-only">Acciones</span>, className: 'text-right', cell: memberMenu }] : []),
                  ]}
                  card={(m) => (
                    <div className="mx-5 rounded-[10px] border border-gray-200 p-3 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        {person(m)}
                        {isAdmin && memberMenu(m)}
                      </div>
                      <span className="text-[13px] text-gray-600">Último ingreso: {lastSeen(m.lastSignInAt)}</span>
                      {isAdmin ? roleSelect(m) : <span><Badge>{COMPANY_ROLE_LABELS[m.role]}</Badge></span>}
                    </div>
                  )}
                />
                <div className="h-5 sm:hidden" />

                {isAdmin && (
                  <form onSubmit={invite} aria-label="Invitar" className="border-t border-gray-100 p-5 flex flex-wrap items-end gap-3">
                    <label className={`${labelClass} flex-1 basis-[220px]`}>
                      Mail
                      <input ref={inviteRef} type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required maxLength={254}
                        placeholder="mail@ejemplo.com" className={selectClass} />
                    </label>
                    <label className={`${labelClass} max-sm:basis-full`}>
                      Rol
                      <select value={inviteRole} onChange={(e) => isCompanyRole(e.target.value) && setInviteRole(e.target.value)} className={`${selectClass} sm:!w-auto`}>
                        {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
                      </select>
                    </label>
                    <button type="submit" disabled={busy || !inviteEmail.trim()} className={`${btnMain} max-sm:w-full`}>Enviar invitación</button>
                  </form>
                )}
              </Card>

              {isAdmin && data.invitations.length > 0 && (
                <Card padded={false} className="overflow-hidden">
                  <div className="p-5 pb-2"><CardHeader title={`Invitaciones pendientes · ${data.invitations.length}`} /></div>
                  <ul className="m-0 p-0 list-none">
                    {data.invitations.map((inv) => (
                      <li key={inv.id} className="px-5 py-2 border-t border-gray-100 first:border-t-0 flex items-center justify-between gap-3 flex-wrap">
                        <span className="flex items-center gap-2 flex-wrap min-w-0 text-sm text-gray-900 break-all">
                          {inv.email}
                          <Badge tone="warn">{COMPANY_ROLE_LABELS[inv.role]}</Badge>
                        </span>
                        <button type="button" disabled={busy} onClick={() => revoke(inv.id)} className={linkBtn}>Revocar</button>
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
    </div>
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
  const reciben = new Set(reparto.reciben);
  const toggle = (id: string) => {
    const next = new Set(reciben);
    if (next.has(id)) next.delete(id); else next.add(id);
    onChange({ reciben: ventas.map((m) => m.userId).filter((u) => next.has(u)) });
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
          <fieldset className="m-0 p-0 border-0 flex flex-col gap-1">
            <legend className="mb-1 text-[13px] font-medium text-gray-700">Reciben consultas</legend>
            {ventas.map((m) => (
              <label key={m.userId} className="flex items-center gap-3 min-h-[44px] cursor-pointer">
                <input type="checkbox" checked={reciben.has(m.userId)} disabled={busy} onChange={() => toggle(m.userId)} className="size-4 accent-gray-900" />
                <span className="flex-1 min-w-0 text-sm text-gray-900 truncate">{memberName(m)}</span>
                {reparto.activo && reparto.siguiente === m.userId && <Badge tone="new">Le toca</Badge>}
              </label>
            ))}
          </fieldset>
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

'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import QuotaRequestForm from '@/components/admin/QuotaRequestForm';
import { COMPANY_ROLES, COMPANY_ROLE_LABELS, isCompanyRole, type CompanyRole } from '@/lib/company-roles';

interface Member {
  userId: string;
  email: string | null;
  displayName: string | null;
  handle: string | null;
  avatarImage: string | null;
  role: CompanyRole;
}

interface EmpresaData {
  company: { id: string; name: string; status: 'pending' | 'approved' | 'blocked'; maxProjects: number; projectCount: number };
  role: CompanyRole;
  members: Member[];
  invitations: { id: string; email: string; role: CompanyRole; createdAt: string }[];
}

const CARD = 'rounded-[14px] border border-gray-200 bg-white p-5 sm:p-6 flex flex-col gap-3';
const PRIMARY_BTN = 'min-h-[44px] px-5 rounded-[10px] bg-brand-700 text-white text-sm font-semibold disabled:opacity-60';
const LINK_BTN = 'min-h-[40px] px-2 text-sm font-semibold text-red-700 hover:underline disabled:opacity-60';
const FIELD = 'w-full min-h-[44px] px-3.5 rounded-[10px] border border-gray-200 bg-white text-sm text-gray-900 outline-none focus:border-brand-700 placeholder:text-gray-500';

export default function EmpresaPage() {
  const toast = useToast();
  const [data, setData] = useState<EmpresaData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CompanyRole>('editor');
  const [busy, setBusy] = useState(false);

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

  useEffect(load, []);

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

  const removeMember = (m: Member) => {
    if (!window.confirm(`¿Sacar a ${m.email ?? m.displayName ?? 'este miembro'} de la empresa?`)) return;
    return act(`/api/admin/empresa/miembros/${m.userId}`, { method: 'DELETE' }, 'Miembro eliminado.', 'No se pudo sacar al miembro.');
  };

  const revoke = (id: string) =>
    act(`/api/admin/empresa/invitaciones/${id}`, { method: 'DELETE' }, 'Invitación revocada.', 'No se pudo revocar la invitación.');

  const isAdmin = data?.role === 'administrador';

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F5F3EE]">
      <main className="max-w-[720px] mx-auto px-4 py-8 sm:px-10 sm:py-10 flex flex-col gap-6">
        <div>
          <h1 className="m-0 text-[36px] sm:text-[44px] leading-none font-semibold text-gray-900">Equipo</h1>
          {data && (
            <p className="m-0 mt-2 text-sm text-gray-600">
              {data.company.projectCount} de {data.company.maxProjects} proyectos
            </p>
          )}
        </div>

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!data && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {data && (
          <>
            <section className={CARD} aria-label="Nombre">
              <h2 className="m-0 text-lg font-semibold text-gray-900">Nombre</h2>
              {isAdmin ? (
                <form onSubmit={rename} className="flex gap-2 flex-wrap">
                  <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required aria-label="Nombre de la empresa" className={`${FIELD} flex-1 min-w-[200px]`} />
                  <button type="submit" disabled={busy || !name.trim() || name.trim() === data.company.name} className={PRIMARY_BTN}>Guardar</button>
                </form>
              ) : (
                <p className="m-0 text-sm text-gray-900">{data.company.name}</p>
              )}
            </section>

            {isAdmin && data.company.status === 'approved' && (
              <section className={CARD} aria-label="Cupo de proyectos">
                <h2 className="m-0 text-lg font-semibold text-gray-900">Cupo de proyectos</h2>
                <p className="m-0 text-sm text-gray-600">
                  {data.company.projectCount} de {data.company.maxProjects} proyectos
                </p>
                <QuotaRequestForm maxProjects={data.company.maxProjects} />
              </section>
            )}

            <section className={CARD} aria-label="Miembros">
              <h2 className="m-0 text-lg font-semibold text-gray-900">Miembros</h2>
              <ul className="m-0 p-0 list-none flex flex-col gap-3">
                {data.members.map((m) => (
                  <li key={m.userId} className="flex items-center justify-between gap-3 flex-wrap">
                    <span className="text-sm text-gray-900 min-w-0">
                      <strong className="font-semibold">{m.displayName ?? m.email ?? 'Sin nombre'}</strong>
                      {m.displayName && m.email && <span className="text-gray-600"> · {m.email}</span>}
                    </span>
                    {isAdmin ? (
                      <span className="flex items-center gap-2">
                        <select
                          value={m.role}
                          disabled={busy}
                          aria-label={`Rol de ${m.email ?? m.displayName ?? 'miembro'}`}
                          onChange={(e) => isCompanyRole(e.target.value) && changeRole(m.userId, e.target.value)}
                          className={`${FIELD} !w-auto`}
                        >
                          {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
                        </select>
                        <button type="button" disabled={busy} onClick={() => removeMember(m)} className={LINK_BTN}>Sacar</button>
                      </span>
                    ) : (
                      <span className="text-sm text-gray-600">{COMPANY_ROLE_LABELS[m.role]}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {isAdmin && (
              <>
                <form onSubmit={invite} className={CARD} aria-label="Invitar">
                  <h2 className="m-0 text-lg font-semibold text-gray-900">Invitar a alguien</h2>
                  <div className="flex gap-2 flex-wrap">
                    <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required maxLength={254}
                      placeholder="mail@ejemplo.com" aria-label="Mail a invitar" className={`${FIELD} flex-1 min-w-[200px]`} />
                    <select value={inviteRole} onChange={(e) => isCompanyRole(e.target.value) && setInviteRole(e.target.value)} aria-label="Rol de la invitación" className={`${FIELD} !w-auto`}>
                      {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
                    </select>
                    <button type="submit" disabled={busy || !inviteEmail.trim()} className={PRIMARY_BTN}>Invitar</button>
                  </div>
                </form>

                {data.invitations.length > 0 && (
                  <section className={CARD} aria-label="Invitaciones pendientes">
                    <h2 className="m-0 text-lg font-semibold text-gray-900">Invitaciones pendientes</h2>
                    <ul className="m-0 p-0 list-none flex flex-col gap-2.5">
                      {data.invitations.map((inv) => (
                        <li key={inv.id} className="flex items-center justify-between gap-3 flex-wrap">
                          <span className="text-sm text-gray-900">{inv.email} · {COMPANY_ROLE_LABELS[inv.role]}</span>
                          <button type="button" disabled={busy} onClick={() => revoke(inv.id)} className={LINK_BTN}>Revocar</button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

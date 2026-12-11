'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { COMPANY_ROLES, COMPANY_ROLE_LABELS, isCompanyRole, type CompanyRole } from '@/lib/company-roles';
import { countPeople, filterPeople, parsePersonFilter, type PersonFilter } from '@/lib/platform-people';
import { Avatar, Badge, Card, screenLeadClass, btnPrimary, btnSecondary, fieldClass } from '@/components/admin/panel-ui';
import ResponsiveTable from '@/components/admin/ResponsiveTable';
import SegmentedTabs from '@/components/admin/SegmentedTabs';
import Dialog from '@/components/ui/Dialog';
import Popover, { MenuItem } from '@/components/ui/Popover';
import { usePlatformData } from '../_lib/use-platform-data';
import { usePlatformActions } from '../_lib/use-platform-actions';
import type { Person } from '../_lib/types';
import { fmtDate, roleLabel } from '../_lib/format';

const selectClass = `${fieldClass} !min-h-[44px]`;

// Personas de la plataforma: cuentas registradas, con su empresa y último ingreso.
export default function PersonasSection() {
  const { companies, people, loadError, reload } = usePlatformData({ empresas: true, personas: true });
  const { busy, send } = usePlatformActions(reload);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  // ?filtro=sin-empresa (link del Resumen) y los demás filtros viven en la URL.
  const filter = parsePersonFilter(search.get('filtro'));
  const [q, setQ] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  // "Sumar a empresa": la persona elegida y lo elegido para ella.
  const [assigning, setAssigning] = useState<Person | null>(null);
  const [assignCompany, setAssignCompany] = useState('');
  const [assignRole, setAssignRole] = useState<CompanyRole>('editor');

  const setFilter = (f: PersonFilter) => {
    const p = new URLSearchParams(search.toString());
    if (f === 'todas') p.delete('filtro'); else p.set('filtro', f);
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };

  const visible = useMemo(() => filterPeople(people ?? [], filter, q), [people, filter, q]);
  const counts = useMemo(() => countPeople(people ?? []), [people]);

  // Persona sin empresa: se la suma con la misma ruta que el formulario de la tarjeta.
  const assignPerson = async () => {
    const target = (companies ?? []).find((c) => c.id === assignCompany);
    if (!assigning?.email || !target) return;
    const done = await send(
      `/api/admin/plataforma/empresas/${target.id}/miembros`,
      'POST',
      { email: assigning.email, role: assignRole },
      `${assigning.email} ahora está en ${target.name}.`,
      'No se pudo sumar a la persona.',
    );
    if (done) setAssigning(null);
  };

  const openAssign = (p: Person) => { setMenuFor(null); setAssignCompany(''); setAssignRole('editor'); setAssigning(p); };

  const who = (p: Person) => (
    <span className="flex items-center gap-3 min-w-0">
      <Avatar name={p.displayName} email={p.email} />
      <span className="min-w-0 flex flex-col">
        <span className="text-sm font-medium text-gray-900 truncate">{p.displayName ?? p.email ?? '—'}</span>
        {p.displayName && <span className="text-xs text-gray-600 truncate">{p.email ?? '—'}</span>}
      </span>
    </span>
  );

  const company = (p: Person) =>
    p.company ? (
      <span className="flex items-center gap-2 flex-wrap">
        <Link href={`/admin/plataforma/empresas/${p.company.id}`} className="text-sm text-gray-900 hover:underline">{p.company.name}</Link>
        <Badge tone="neutral">{roleLabel(p.company.role)}</Badge>
      </span>
    ) : (
      <Badge tone="new">Sin empresa</Badge>
    );

  const menu = (p: Person) => {
    if (!p.company && !p.email) return null;
    return (
      <div className="relative">
        <button
          type="button" aria-haspopup="menu" aria-expanded={menuFor === p.id} aria-label={`Acciones de ${p.email ?? p.displayName ?? 'la persona'}`}
          onClick={() => setMenuFor(menuFor === p.id ? null : p.id)}
          className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-lg text-gray-700 hover:bg-gray-100"
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
        </button>
        <Popover open={menuFor === p.id} onClose={() => setMenuFor(null)} role="menu" ariaLabel={`Acciones de ${p.email ?? p.displayName ?? 'la persona'}`}>
          {p.company
            ? <MenuItem onClick={() => router.push(`/admin/plataforma/empresas/${p.company!.id}`)}>Ver empresa</MenuItem>
            : <MenuItem onClick={() => openAssign(p)}>Sumar a empresa</MenuItem>}
        </Popover>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-x-6 gap-y-3 flex-wrap">
        <div className="min-w-0 flex flex-col gap-1">
          <h1 className="sr-only">Personas</h1>
          <p className={screenLeadClass}>Cuentas registradas en la plataforma</p>
        </div>
      </div>

      {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
      {!people && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

      {companies && people && (
        <Card padded={false} className="overflow-hidden">
          <div className="p-3 flex gap-3 flex-wrap items-center border-b border-gray-100">
            <SegmentedTabs<PersonFilter>
              label="Filtro"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'todas', label: 'Todas' },
                { value: 'sin-empresa', label: `Sin empresa ${counts.sinEmpresa}` },
                { value: 'administradores', label: 'Administradores' },
                { value: 'gestores', label: 'Gestores' },
                { value: 'editores', label: 'Editores' },
              ]}
            />
            <input
              type="search" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por mail o nombre" aria-label="Buscar por mail o nombre" className={`${fieldClass} flex-[1_1_220px] min-w-0 sm:max-w-[420px]`}
            />
          </div>
          <div className="max-sm:p-3">
          <ResponsiveTable<Person>
            rows={visible}
            rowKey={(p) => p.id}
            empty={<p className="m-0 p-4 text-sm text-gray-600">Nadie coincide con la búsqueda.</p>}
            columns={[
              { key: 'persona', header: 'Persona', cell: who },
              { key: 'empresa', header: 'Empresa', cell: company },
              { key: 'alta', header: 'Alta', cell: (p) => <span className="text-gray-600">{fmtDate(p.createdAt)}</span>, className: 'whitespace-nowrap' },
              { key: 'ingreso', header: 'Último ingreso', cell: (p) => <span className="text-gray-600">{fmtDate(p.lastSignInAt)}</span>, className: 'whitespace-nowrap' },
              { key: 'acciones', header: <span className="sr-only">Acciones</span>, cell: (p) => <div className="flex justify-end">{menu(p)}</div>, className: 'w-14' },
            ]}
            card={(p) => (
              <div className="rounded-xl border border-gray-200 bg-white p-3.5 flex flex-col gap-2.5">
                <div className="flex items-start justify-between gap-2">
                  {who(p)}
                  {menu(p)}
                </div>
                {company(p)}
                <p className="m-0 text-xs text-gray-600">Alta {fmtDate(p.createdAt)} · Último ingreso {fmtDate(p.lastSignInAt)}</p>
              </div>
            )}
          />
          </div>
        </Card>
      )}

      <Dialog
        open={assigning !== null}
        onClose={() => setAssigning(null)}
        title="Sumar a una empresa"
        description={assigning?.email ?? undefined}
        footer={(
          <>
            <button type="button" onClick={() => setAssigning(null)} className={btnSecondary}>Cancelar</button>
            <button type="submit" form="sumar-persona" disabled={busy || !assignCompany} className={btnPrimary}>Sumar</button>
          </>
        )}
      >
        <form id="sumar-persona" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void assignPerson(); }}>
          <label className="flex flex-col gap-1 text-sm text-gray-900">
            Empresa
            <select value={assignCompany} onChange={(e) => setAssignCompany(e.target.value)} required className={selectClass}>
              <option value="" disabled>Elegí la empresa</option>
              {(companies ?? [])
                .filter((c) => c.status !== 'blocked')
                .slice()
                .sort((a, b) => a.name.localeCompare(b.name, 'es'))
                .map((c) => <option key={c.id} value={c.id}>{c.name}{c.status === 'pending' ? ' (pendiente)' : ''}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-gray-900">
            Rol
            <select value={assignRole} onChange={(e) => isCompanyRole(e.target.value) && setAssignRole(e.target.value)} className={selectClass}>
              {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
            </select>
          </label>
        </form>
      </Dialog>
    </div>
  );
}

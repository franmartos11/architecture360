'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { daysSince, lastSignInByCompany } from '@/lib/platform-overview';
import { currentMonth, type AiUsageSummary } from '@/lib/platform-ai-usage';
import { COMPANY_ROLES, COMPANY_ROLE_LABELS, isCompanyRole, type CompanyRole } from '@/lib/company-roles';

type Status = 'pending' | 'approved' | 'blocked';

interface CompanyRow {
  id: string;
  name: string;
  status: Status;
  maxProjects: number;
  projectCount: number;
  memberCount: number;
  requestedBy: { email: string | null; displayName: string | null } | null;
  requestNote: string | null;
  createdAt: string;
  approvedAt: string | null;
  invitations: { id: string; email: string; role: string; createdAt: string }[];
  projects: ProjectRow[];
  quotaRequest: { id: string; requestedMax: number; note: string | null; createdAt: string } | null;
  adminNotes: AdminNotes | null;
}

interface AdminNotes {
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string;
  updatedAt: string;
}

interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  published: boolean;
  leads: number;
  uncontacted: number;
  upcomingVisits: number;
}

interface Summary {
  days: number;
  totals: {
    companies: { approved: number; pending: number; blocked: number };
    projects: number;
    published: number;
    leads: number;
    uncontacted: number;
    upcomingVisits: number;
  };
  atLimit: { id: string; name: string; projectCount: number; maxProjects: number }[];
  quiet: { id: string; name: string; projectCount: number }[];
  quotaRequests: { companyId: string; companyName: string; requestedMax: number }[];
}

interface Person {
  id: string;
  email: string | null;
  displayName: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  company: { id: string; name: string; role: string } | null;
}

interface SupportLogRow {
  id: string;
  companyId: string;
  companyName: string | null;
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
}

interface SupportState {
  active: { id: string; companyId: string; companyName: string; expiresAt: string } | null;
  log: SupportLogRow[];
}

interface Conflict {
  userId: string;
  email: string | null;
  projectId: string | null;
  projectName: string | null;
  companyId: string | null;
  companyName: string | null;
  previousRole: string | null;
  createdAt: string;
}

const STATUS_LABELS: Record<Status, string> = { pending: 'Pendiente', approved: 'Aprobada', blocked: 'Bloqueada' };
const STATUS_BADGE: Record<Status, string> = {
  pending: 'bg-amber-100 text-amber-900',
  approved: 'bg-emerald-100 text-emerald-900',
  blocked: 'bg-red-100 text-red-800',
};
const roleLabel = (role: string | undefined) => (isCompanyRole(role) ? COMPANY_ROLE_LABELS[role] : role ?? '—');

const CARD = 'rounded-[14px] border border-gray-200 bg-white p-5 sm:p-6 flex flex-col gap-3';
const PRIMARY_BTN = 'min-h-[44px] px-5 rounded-[10px] bg-brand-700 text-white text-sm font-semibold disabled:opacity-60';
const LINK_BTN = 'min-h-[40px] px-2 text-sm font-semibold text-brand-700 hover:underline disabled:opacity-60';
const DANGER_BTN = 'min-h-[40px] px-2 text-sm font-semibold text-red-700 hover:underline disabled:opacity-60';
const FIELD = 'min-h-[44px] px-3.5 rounded-[10px] border border-gray-200 bg-white text-sm text-gray-900 outline-none focus:border-brand-700 placeholder:text-gray-500';
const TAB = 'min-h-[44px] px-4 rounded-[10px] text-sm font-semibold';
const SECTION_TITLE = 'm-0 text-xs font-semibold uppercase tracking-wide text-gray-500';

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-AR') : '—');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

// Cómo terminó una sesión del registro.
function supportOutcome(r: SupportLogRow, activeId: string | null): string {
  if (r.id === activeId) return `activa hasta las ${fmtTime(r.expiresAt)}`;
  if (r.endedAt && r.endedAt < r.expiresAt) return `salió ${fmtDateTime(r.endedAt)}`;
  return `venció ${fmtDateTime(r.expiresAt)}`;
}

function Stat({ label, value, detail, warn = false }: { label: string; value: number | string; detail?: string; warn?: boolean }) {
  return (
    <div className={`rounded-[12px] border p-4 flex flex-col gap-1 ${warn ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-white'}`}>
      <span className="text-xs font-semibold uppercase tracking-wide text-gray-600">{label}</span>
      <span className={`text-[28px] leading-none font-semibold ${warn ? 'text-amber-900' : 'text-gray-900'}`}>{value}</span>
      {detail && <span className="text-xs text-gray-600">{detail}</span>}
    </div>
  );
}

const fmtUsd = (n: number) => `USD ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ORIGIN_LABELS: Record<string, string> = { respuesta: 'Respuesta', seguimiento: 'Seguimiento', web: 'Web', simulador: 'Simulador' };

// Los últimos 6 meses (hora Argentina), del actual hacia atrás.
function lastMonths(count: number): { value: string; label: string }[] {
  const [y, m] = currentMonth(new Date()).split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 15));
    const name = d.toLocaleDateString('es-AR', { month: 'long', timeZone: 'UTC' });
    return { value: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, label: `${name} ${d.getUTCFullYear()}` };
  });
}

function AiUsageTab({ get }: { get: <T>(url: string) => Promise<T> }) {
  const months = useMemo(() => lastMonths(6), []);
  const [month, setMonth] = useState(months[0].value);
  const [data, setData] = useState<AiUsageSummary | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    get<AiUsageSummary>(`/api/admin/plataforma/uso-ia?month=${month}`)
      .then((d) => { if (alive) setData(d); })
      .catch(() => { if (alive) setError('No se pudo cargar el uso de IA.'); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  return (
    <section className={CARD} aria-label="Uso de IA">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="m-0 text-lg font-semibold text-gray-900">Uso de IA</h2>
        <select aria-label="Mes" value={month} onChange={(e) => { setMonth(e.target.value); setData(null); setError(''); setOpen(null); }} className={FIELD}>
          {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </div>
      {error && <p role="alert" className="m-0 text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="m-0 text-sm text-gray-600">Cargando…</p>}
      {data && (
        <>
          <p className="m-0 text-sm text-gray-900">
            <strong className="text-[28px] leading-none font-semibold">{fmtUsd(data.totalUsd)}</strong>
            <span className="text-gray-600"> · {plural(data.responses, 'respuesta', 'respuestas')}</span>
          </p>
          {data.unpriced > 0 && (
            <p className="m-0 text-xs text-amber-900">
              {data.unpriced} {data.unpriced === 1 ? 'respuesta con un modelo sin precio cargado: no suma' : 'respuestas con un modelo sin precio cargado: no suman'} costo.
            </p>
          )}
          {data.companies.length === 0 ? (
            <p className="m-0 text-sm text-gray-600">No hubo respuestas de IA en este mes.</p>
          ) : (
            <ul className="m-0 p-0 list-none flex flex-col divide-y divide-gray-100">
              {data.companies.map((c) => (
                <li key={c.id} className="py-2 flex flex-col gap-2">
                  <button
                    type="button"
                    aria-expanded={open === c.id}
                    onClick={() => setOpen(open === c.id ? null : c.id)}
                    className="min-h-[44px] flex items-center justify-between gap-3 text-left text-sm text-gray-900"
                  >
                    <span className="font-medium">{c.name}</span>
                    <span className="text-gray-600">{fmtUsd(c.usd)} · {plural(c.responses, 'respuesta', 'respuestas')}</span>
                  </button>
                  {open === c.id && (
                    <div className="grid sm:grid-cols-2 gap-3 pb-2">
                      <div>
                        <h3 className={SECTION_TITLE}>Por proyecto</h3>
                        <ul className="m-0 mt-1 p-0 list-none flex flex-col gap-1 text-sm text-gray-900">
                          {c.projects.map((p) => (
                            <li key={p.id} className="flex justify-between gap-2">
                              <span>{p.name}</span>
                              <span className="text-gray-600">{fmtUsd(p.usd)} · {p.responses}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h3 className={SECTION_TITLE}>Por origen</h3>
                        <ul className="m-0 mt-1 p-0 list-none flex flex-col gap-1 text-sm text-gray-900">
                          {Object.entries(c.byOrigin).map(([o, n]) => (
                            <li key={o} className="flex justify-between gap-2">
                              <span>{ORIGIN_LABELS[o] ?? o}</span>
                              <span className="text-gray-600">{n}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

export default function PlataformaPage() {
  const toast = useToast();
  const [tab, setTab] = useState<'empresas' | 'personas' | 'soporte' | 'conflictos' | 'ia'>('empresas');
  // null = automático: Pendientes si hay alguna, si no Todas.
  const [chosenFilter, setFilter] = useState<'pending' | 'all' | null>(null);
  const [companies, setCompanies] = useState<CompanyRow[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [support, setSupport] = useState<SupportState | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [aiMonthly, setAiMonthly] = useState<AiUsageSummary | null>(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [openSettings, setOpenSettings] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newQuota, setNewQuota] = useState('1');
  // Formulario "Agregar persona" por empresa.
  const [addEmail, setAddEmail] = useState<Record<string, string>>({});
  const [addRole, setAddRole] = useState<Record<string, CompanyRole>>({});
  // Cupo a aprobar / editar y nombre por empresa; los valores solo existen mientras se editan.
  const [quotas, setQuotas] = useState<Record<string, string>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  // Notas internas por empresa: borrador mientras se edita y si la sección vacía está desplegada.
  const [noteDrafts, setNoteDrafts] = useState<Record<string, Omit<AdminNotes, 'updatedAt'>>>({});
  const [noteOpen, setNoteOpen] = useState<Record<string, boolean>>({});
  // "Sumar a empresa" desde Personas: la fila abierta y lo elegido.
  const [movingProject, setMovingProject] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState<Record<string, string>>({});
  const [assigning, setAssigning] = useState<string | null>(null);
  const [assignCompany, setAssignCompany] = useState('');
  const [assignRole, setAssignRole] = useState<CompanyRole>('editor');

  const get = async <T,>(url: string): Promise<T> => {
    const res = await fetch(url);
    if (res.status === 401) { window.location.href = '/admin/login'; throw new Error('401'); }
    if (res.status === 404) { window.location.href = '/admin/acceso'; throw new Error('404'); }
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  };

  const load = () => {
    Promise.all([
      get<{ companies: CompanyRow[]; summary: Summary }>('/api/admin/plataforma/empresas'),
      get<{ people: Person[] }>('/api/admin/plataforma/personas'),
      get<{ conflicts: Conflict[] }>('/api/admin/plataforma/conflictos'),
      // Si el SQL del modo soporte todavía no se corrió, el resto del panel anda igual.
      get<SupportState>('/api/admin/plataforma/soporte').catch(() => null),
    ])
      .then(([c, p, k, sup]) => {
        setSupport(sup);
        setCompanies(c.companies);
        setSummary(c.summary);
        setPeople(p.people);
        setConflicts(k.conflicts);
        setLoadError('');
      })
      .catch((err) => {
        if (err?.message === '401' || err?.message === '404') return;
        console.error(err);
        setLoadError('No se pudo cargar el panel. Probá de nuevo en un rato.');
      });
  };

  useEffect(load, []);

  // Último ingreso por empresa, calculado de Personas (ya cargadas). Sin personas, no se muestra nada.
  const lastSignIns = useMemo(() => (people ? lastSignInByCompany(people) : null), [people]);
  const lastSignInLabel = (companyId: string): string | null => {
    if (!lastSignIns) return null;
    const d = daysSince(lastSignIns[companyId] ?? null, new Date());
    if (d === null) return 'nunca';
    return d === 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
  };
  const inactive = useMemo(() => {
    if (!lastSignIns || !companies) return [];
    const now = new Date();
    return companies.filter((c) => {
      if (c.status !== 'approved') return false;
      const d = daysSince(lastSignIns[c.id] ?? null, now);
      return d === null || d >= 30;
    });
  }, [lastSignIns, companies]);

  // Gasto de IA del mes por empresa, para cada tarjeta (sin uso → USD 0,00).
  const aiByCompany = useMemo(() => new Map((aiMonthly?.companies ?? []).map((x) => [x.id, x.usd])), [aiMonthly]);

  // La tarjeta "IA este mes" carga aparte: si falla, no aparece.
  useEffect(() => {
    let alive = true;
    fetch('/api/admin/plataforma/uso-ia')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setAiMonthly(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const patch = async (id: string, body: Record<string, unknown>, okMessage: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/plataforma/empresas/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        toast(okMessage);
        load();
        return;
      }
      const data = await res.json().catch(() => ({}));
      toast(data.error ?? 'No se pudo guardar el cambio.', 'error');
    } catch {
      toast('No se pudo guardar el cambio.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // Rescate: saca a una persona de su empresa sin chequear que quede un
  // administrador (p. ej. la única de una empresa bloqueada), para que pueda
  // volver a pedir acceso o aceptar otra invitación.
  const removeMember = async (m: Person, companyName: string) => {
    if (!window.confirm(`¿Sacar a ${m.email ?? m.displayName ?? 'esta persona'} de ${companyName}?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/plataforma/miembros/${m.id}`, { method: 'DELETE' });
      if (res.ok) {
        toast('Persona sacada de la empresa.');
        load();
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
        load();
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

  const resolveQuotaRequest = (requestId: string, action: 'approve' | 'dismiss') =>
    send(
      `/api/admin/plataforma/pedidos-cupo/${requestId}`,
      'PATCH',
      { action },
      action === 'approve' ? 'Pedido aprobado: ya tienen el cupo nuevo.' : 'Pedido descartado.',
      'No se pudo resolver el pedido.',
      // Otro click u otra pestaña ya lo resolvió: se recarga para ver cómo quedó.
      (data) => {
        toast(typeof data.error === 'string' ? data.error : 'Ese pedido ya se resolvió.', 'error');
        load();
      },
    );

  const createCompany = async () => {
    const quota = Number(newQuota);
    if (!newName.trim() || newQuota.trim() === '' || !Number.isInteger(quota) || quota < 0) return;
    const created = await send('/api/admin/plataforma/empresas', 'POST', { name: newName, maxProjects: quota }, 'Empresa creada. Ahora sumale gente.', 'No se pudo crear la empresa.');
    if (created) {
      setCreating(false);
      setNewName('');
      setNewQuota('1');
      setFilter('all');
    }
  };

  const addPerson = async (c: CompanyRow, move = false): Promise<void> => {
    const email = (addEmail[c.id] ?? '').trim();
    const role = addRole[c.id] ?? 'editor';
    if (!email) return;
    const done = await send(
      `/api/admin/plataforma/empresas/${c.id}/miembros`,
      'POST',
      { email, role, ...(move ? { move: true } : {}) },
      null,
      'No se pudo agregar a la persona.',
      async (data) => {
        if (data.needsMove) {
          const from = String(data.fromCompany ?? 'otra empresa');
          if (window.confirm(`${email} está en ${from}. ¿La movés a ${c.name}? Sus proyectos se quedan en ${from}.`)) {
            await addPerson(c, true);
          }
          return;
        }
        toast(String(data.error ?? 'No se pudo agregar a la persona.'), 'error');
      },
    );
    if (done) {
      toast(
        done.result === 'invited'
          ? `${email} no tiene cuenta: le mandamos una invitación por mail.`
          : done.result === 'moved'
            ? `${email} pasó a ${c.name}.`
            : `${email} ya está en ${c.name}.`,
      );
      setAddEmail((a) => ({ ...a, [c.id]: '' }));
    }
  };

  // Persona sin empresa: se la suma con la misma ruta que el formulario de la tarjeta.
  const assignPerson = async (p: Person) => {
    const target = (companies ?? []).find((c) => c.id === assignCompany);
    if (!p.email || !target) return;
    const done = await send(
      `/api/admin/plataforma/empresas/${target.id}/miembros`,
      'POST',
      { email: p.email, role: assignRole },
      `${p.email} ahora está en ${target.name}.`,
      'No se pudo sumar a la persona.',
    );
    if (done) setAssigning(null);
  };

  // Pasa un proyecto a otra empresa, avisando antes qué viaja con él y si la de destino se pasa del cupo.
  const moveProject = async (p: ProjectRow, from: CompanyRow) => {
    const target = companies?.find((x) => x.id === moveTarget[p.id]);
    if (!target) return;
    const after = target.projectCount + 1;
    const lines = [
      `¿Pasar ${p.name} a ${target.name}? Se van con el proyecto el sitio, el dominio, las consultas, las visitas y el bot. La gente de ${from.name} deja de verlo.`,
    ];
    if (after > target.maxProjects) lines.push(`${target.name} va a quedar con ${after} proyectos y su cupo es ${target.maxProjects}.`);
    if (target.status === 'pending') lines.push(`${target.name} todavía no está aprobada: hasta que la apruebes, su gente no ve el proyecto y el chat del sitio queda apagado.`);
    lines.push('Si el tema usa una fuente subida por la empresa, la vista previa vuelve a la fuente estándar.');
    if (!window.confirm(lines.join('\n\n'))) return;
    const done = await send(
      `/api/admin/plataforma/proyectos/${p.id}/mover`,
      'POST',
      { companyId: target.id },
      `${p.name} ahora es de ${target.name}.`,
      'No se pudo pasar el proyecto.',
    );
    if (done) setMovingProject(null);
  };

  // Abre una sesión de soporte de 2 horas y lleva a los proyectos de la empresa.
  const enterSupport = async (c: CompanyRow) => {
    if (!window.confirm(`¿Entrar como soporte a ${c.name}? Vas a poder ver y cambiar todos sus proyectos durante 2 horas. Queda registrado.`)) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/plataforma/soporte', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: c.id }),
      });
      if (res.ok) {
        window.location.assign('/admin/proyectos');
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

  // Desde el resumen: muestra todas las empresas y baja hasta la tarjeta.
  const goToCompany = (id: string) => {
    setTab('empresas');
    setFilter('all');
    window.setTimeout(() => document.getElementById(`empresa-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const changeRole = (m: Person, role: CompanyRole) =>
    send(`/api/admin/plataforma/miembros/${m.id}`, 'PATCH', { role }, 'Rol actualizado.', 'No se pudo cambiar el rol.');

  const cancelInvitation = (id: string, email: string) => {
    if (!window.confirm(`¿Cancelar la invitación a ${email}?`)) return;
    send(`/api/admin/plataforma/invitaciones/${id}`, 'DELETE', undefined, 'Invitación cancelada.', 'No se pudo cancelar la invitación.');
  };

  // El input de cupo arranca en 1 al aprobar y en el valor actual al editar.
  const savedNotesOf = (c: CompanyRow) => ({
    contactName: c.adminNotes?.contactName ?? '',
    contactEmail: c.adminNotes?.contactEmail ?? '',
    contactPhone: c.adminNotes?.contactPhone ?? '',
    notes: c.adminNotes?.notes ?? '',
  });
  const notesDraftOf = (c: CompanyRow) => noteDrafts[c.id] ?? savedNotesOf(c);
  const saveNotes = async (c: CompanyRow) => {
    const draft = notesDraftOf(c);
    const ok = await send(`/api/admin/plataforma/empresas/${c.id}/notas`, 'PUT', draft, 'Notas guardadas', 'No se pudieron guardar las notas');
    if (ok) setNoteDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => id !== c.id)));
  };
  const quotaOf = (c: CompanyRow) => quotas[c.id] ?? String(c.status === 'pending' ? 1 : c.maxProjects);
  const parsedQuota = (c: CompanyRow) => {
    const n = Number(quotaOf(c));
    return quotaOf(c).trim() !== '' && Number.isInteger(n) && n >= 0 ? n : null;
  };

  const pendingCount = (companies ?? []).filter((c) => c.status === 'pending').length;
  const filter = chosenFilter ?? (pendingCount > 0 ? 'pending' : 'all');
  const visible = useMemo(
    () => (companies ?? []).filter((c) => filter === 'all' || c.status === 'pending'),
    [companies, filter]
  );

  const filteredPeople = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (people ?? []).filter((p) => !q || (p.email ?? '').toLowerCase().includes(q));
  }, [people, search]);

  const tabs = [
    { id: 'empresas' as const, label: `Empresas${pendingCount ? ` (${pendingCount})` : ''}` },
    { id: 'personas' as const, label: 'Personas' },
    ...(support ? [{ id: 'soporte' as const, label: support.active ? 'Soporte (activo)' : 'Soporte' }] : []),
    { id: 'ia' as const, label: 'Uso de IA' },
    ...(conflicts.length > 0 ? [{ id: 'conflictos' as const, label: `Conflictos (${conflicts.length})` }] : []),
  ];

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F5F3EE]">
      <main className="max-w-[960px] mx-auto px-4 py-8 sm:px-10 sm:py-10 flex flex-col gap-6">
        <h1 className="m-0 text-[36px] sm:text-[44px] leading-none font-semibold text-gray-900">Plataforma</h1>

        {loadError && <p role="alert" className="m-0 text-sm text-red-700">{loadError}</p>}
        {!companies && !loadError && <p className="m-0 text-sm text-gray-600">Cargando…</p>}

        {companies && summary && (
          <section aria-label="Resumen" className="flex flex-col gap-3">
            <h2 className={SECTION_TITLE}>Últimos {summary.days} días</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Stat
                label="Empresas"
                value={summary.totals.companies.approved}
                detail={[
                  'activas',
                  summary.totals.companies.pending ? `${summary.totals.companies.pending} pendientes` : '',
                  summary.totals.companies.blocked ? `${summary.totals.companies.blocked} bloqueadas` : '',
                ].filter(Boolean).join(' · ')}
                warn={summary.totals.companies.pending > 0}
              />
              <Stat label="Proyectos" value={summary.totals.projects} detail={`${summary.totals.published} publicados`} />
              <Stat label="Consultas" value={summary.totals.leads} />
              <Stat label="Sin contactar" value={summary.totals.uncontacted} warn={summary.totals.uncontacted > 0} />
              <Stat label="Visitas próximas" value={summary.totals.upcomingVisits} />
              {aiMonthly && <Stat label="IA este mes" value={fmtUsd(aiMonthly.totalUsd)} detail={plural(aiMonthly.responses, 'respuesta', 'respuestas')} />}
            </div>
            {(summary.quotaRequests.length > 0 || summary.atLimit.length > 0 || summary.quiet.length > 0 || inactive.length > 0) && (
              <div className="grid sm:grid-cols-2 gap-3">
                {summary.quotaRequests.length > 0 && (
                  <div className={CARD}>
                    <h3 className="m-0 text-sm font-semibold text-gray-900">Pedidos de cupo</h3>
                    <p className="m-0 text-xs text-gray-600">Empresas que piden más proyectos.</p>
                    <ul className="m-0 p-0 list-none flex flex-col">
                      {summary.quotaRequests.map((q) => (
                        <li key={q.companyId}>
                          <button type="button" onClick={() => goToCompany(q.companyId)} className={`${LINK_BTN} px-0 text-left`}>
                            {q.companyName} <span className="font-normal text-gray-600">· pide {q.requestedMax} proyectos</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {summary.atLimit.length > 0 && (
                  <div className={CARD}>
                    <h3 className="m-0 text-sm font-semibold text-gray-900">En el límite del cupo</h3>
                    <p className="m-0 text-xs text-gray-600">No pueden crear más proyectos hasta que les subas el cupo.</p>
                    <ul className="m-0 p-0 list-none flex flex-col">
                      {summary.atLimit.map((c) => (
                        <li key={c.id}>
                          <button type="button" onClick={() => goToCompany(c.id)} className={`${LINK_BTN} px-0 text-left`}>
                            {c.name} <span className="font-normal text-gray-600">· {c.projectCount} / {c.maxProjects}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {summary.quiet.length > 0 && (
                  <div className={CARD}>
                    <h3 className="m-0 text-sm font-semibold text-gray-900">Sin consultas en {summary.days} días</h3>
                    <p className="m-0 text-xs text-gray-600">Empresas activas a las que no les llegó ninguna consulta.</p>
                    <ul className="m-0 p-0 list-none flex flex-col">
                      {summary.quiet.map((c) => (
                        <li key={c.id}>
                          <button type="button" onClick={() => goToCompany(c.id)} className={`${LINK_BTN} px-0 text-left`}>
                            {c.name} <span className="font-normal text-gray-600">· {c.projectCount === 0 ? 'sin proyectos' : plural(c.projectCount, 'proyecto', 'proyectos')}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {inactive.length > 0 && (
                  <div className={CARD}>
                    <h3 className="m-0 text-sm font-semibold text-gray-900">Sin ingresos en 30 días</h3>
                    <p className="m-0 text-xs text-gray-600">Empresas activas donde nadie entró al panel en el último mes.</p>
                    <ul className="m-0 p-0 list-none flex flex-col">
                      {inactive.map((c) => (
                        <li key={c.id}>
                          <button type="button" onClick={() => goToCompany(c.id)} className={`${LINK_BTN} px-0 text-left`}>
                            {c.name} <span className="font-normal text-gray-600">· último ingreso: {lastSignInLabel(c.id)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {companies && (
          <>
            {support?.active && (
              <div role="status" className="rounded-[12px] border border-amber-300 bg-amber-50 px-4 py-3 flex items-center gap-3 flex-wrap text-sm text-amber-950">
                <span>
                  Estás en modo soporte en <strong className="font-semibold">{support.active.companyName}</strong> hasta las {fmtTime(support.active.expiresAt)}.
                </span>
                <a href="/admin/proyectos" className={`${LINK_BTN} ml-auto`}>Ir a sus proyectos</a>
                <button type="button" disabled={busy} onClick={leaveSupport} className={DANGER_BTN}>Salir</button>
              </div>
            )}

            <div role="tablist" className="flex gap-2 flex-wrap">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={`${TAB} ${tab === t.id ? 'bg-brand-700 text-white' : 'bg-white border border-gray-200 text-gray-900'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'empresas' && (
              <>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setFilter('pending')} aria-pressed={filter === 'pending'} className={`${LINK_BTN} ${filter === 'pending' ? 'underline' : ''}`}>
                      Pendientes{pendingCount ? ` (${pendingCount})` : ''}
                    </button>
                    <button type="button" onClick={() => setFilter('all')} aria-pressed={filter === 'all'} className={`${LINK_BTN} ${filter === 'all' ? 'underline' : ''}`}>
                      Todas ({companies.length})
                    </button>
                  </div>
                  {!creating && (
                    <button type="button" onClick={() => setCreating(true)} className={PRIMARY_BTN}>+ Nueva empresa</button>
                  )}
                </div>

                {creating && (
                  <form
                    className={CARD}
                    aria-label="Nueva empresa"
                    onSubmit={(e) => { e.preventDefault(); createCompany(); }}
                  >
                    <h2 className="m-0 text-lg font-semibold text-gray-900">Nueva empresa</h2>
                    <p className="m-0 text-sm text-gray-600">Queda aprobada al instante. Después le sumás la gente por mail.</p>
                    <div className="flex gap-2 flex-wrap items-end">
                      <label className="flex flex-col gap-1 text-sm text-gray-900 flex-1 min-w-[220px]">
                        Nombre
                        <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={120} required autoFocus className={FIELD} />
                      </label>
                      <label className="flex flex-col gap-1 text-sm text-gray-900">
                        Cupo de proyectos
                        <input type="number" min={0} step={1} inputMode="numeric" value={newQuota} onChange={(e) => setNewQuota(e.target.value)} required className={`${FIELD} w-32`} />
                      </label>
                      <button type="submit" disabled={busy || !newName.trim()} className={PRIMARY_BTN}>Crear</button>
                      <button type="button" onClick={() => setCreating(false)} className={LINK_BTN}>Cancelar</button>
                    </div>
                  </form>
                )}

                {visible.length === 0 && <p className="m-0 text-sm text-gray-600">No hay empresas para mostrar.</p>}
                {visible.map((c) => {
                  const quota = parsedQuota(c);
                  const members = (people ?? []).filter((p) => p.company?.id === c.id);
                  const full = c.projectCount >= c.maxProjects;
                  return (
                    <section key={c.id} id={`empresa-${c.id}`} className={`${CARD} scroll-mt-20`} aria-label={c.name}>
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="min-w-0 flex flex-col gap-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="m-0 text-lg font-semibold text-gray-900">{c.name}</h2>
                            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS_BADGE[c.status]}`}>{STATUS_LABELS[c.status]}</span>
                          </div>
                          <p className="m-0 text-sm text-gray-600">
                            <span className={full ? 'font-semibold text-amber-800' : ''}>{c.projectCount} / {c.maxProjects} proyectos</span>
                            {' · '}{c.memberCount} {c.memberCount === 1 ? 'persona' : 'personas'}
                            {lastSignInLabel(c.id) && <>{' · '}Último ingreso: {lastSignInLabel(c.id)}</>}
                            {aiMonthly && (
                              <>
                                {' · '}
                                <button type="button" onClick={() => setTab('ia')} className="underline decoration-gray-300 underline-offset-2 hover:text-gray-900" title="Ver el detalle en Uso de IA">
                                  IA este mes: {fmtUsd(aiByCompany.get(c.id) ?? 0)}
                                </button>
                              </>
                            )}
                          </p>
                          {c.requestedBy && (
                            <p className="m-0 text-sm text-gray-600">
                              Pedida por {c.requestedBy.displayName ?? c.requestedBy.email ?? 'alguien'}
                              {c.requestedBy.displayName && c.requestedBy.email && ` (${c.requestedBy.email})`} el {fmtDate(c.createdAt)}
                            </p>
                          )}
                          {c.requestNote && <p className="m-0 text-sm text-gray-900">“{c.requestNote}”</p>}
                          {c.quotaRequest && (
                            <div className="mt-1 flex flex-col gap-2 rounded-[10px] bg-amber-50 p-3">
                              <p className="m-0 text-sm text-gray-900">
                                <strong className="font-semibold">Pide {c.quotaRequest.requestedMax} proyectos</strong>
                                {c.quotaRequest.note && <> · «{c.quotaRequest.note}»</>}
                                <span className="text-gray-600"> · {fmtDate(c.quotaRequest.createdAt)}</span>
                              </p>
                              <div className="flex gap-2 flex-wrap">
                                <button type="button" disabled={busy} onClick={() => resolveQuotaRequest(c.quotaRequest!.id, 'approve')} className={PRIMARY_BTN}>Aprobar</button>
                                <button type="button" disabled={busy} onClick={() => resolveQuotaRequest(c.quotaRequest!.id, 'dismiss')} className={LINK_BTN}>Descartar</button>
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 flex-wrap">
                          {c.status === 'pending' && (
                            <button type="button" disabled={busy || quota === null} onClick={() => quota !== null && patch(c.id, { action: 'approve', maxProjects: quota }, 'Empresa aprobada.')} className={PRIMARY_BTN}>
                              Aprobar con cupo {quota ?? '—'}
                            </button>
                          )}
                          {support && (
                            support.active?.companyId === c.id ? (
                              <a href="/admin/proyectos" className={LINK_BTN}>En soporte · ir</a>
                            ) : (
                              <button type="button" disabled={busy} onClick={() => enterSupport(c)} className={LINK_BTN}>Entrar como soporte</button>
                            )
                          )}
                          <button type="button" onClick={() => setOpenSettings(openSettings === c.id ? null : c.id)} aria-expanded={openSettings === c.id} className={LINK_BTN}>
                            {openSettings === c.id ? 'Cerrar ajustes' : 'Ajustes'}
                          </button>
                        </div>
                      </div>

                      {openSettings === c.id && (
                        <div className="flex flex-col gap-3 rounded-[10px] bg-gray-50 p-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <label className="flex items-center gap-2 text-sm text-gray-900">
                              Cupo
                              <input
                                type="number" min={0} step={1} inputMode="numeric"
                                value={quotaOf(c)}
                                onChange={(e) => setQuotas((q) => ({ ...q, [c.id]: e.target.value }))}
                                aria-label={`Cupo de ${c.name}`}
                                className={`${FIELD} w-24`}
                              />
                            </label>
                            {c.status !== 'pending' && (
                              <button type="button" disabled={busy || quota === null || quota === c.maxProjects} onClick={() => quota !== null && patch(c.id, { action: 'setQuota', maxProjects: quota }, 'Cupo actualizado.')} className={LINK_BTN}>Guardar cupo</button>
                            )}
                          </div>
                          <form
                            className="flex gap-2 flex-wrap"
                            onSubmit={(e) => { e.preventDefault(); patch(c.id, { action: 'rename', name: names[c.id] }, 'Nombre actualizado.'); }}
                          >
                            <input
                              value={names[c.id] ?? c.name}
                              onChange={(e) => setNames((n) => ({ ...n, [c.id]: e.target.value }))}
                              maxLength={120} required aria-label={`Nombre de ${c.name}`}
                              className={`${FIELD} flex-1 min-w-[200px]`}
                            />
                            <button type="submit" disabled={busy || !(names[c.id] ?? '').trim() || (names[c.id] ?? '').trim() === c.name} className={LINK_BTN}>Cambiar nombre</button>
                          </form>
                          <div>
                            {c.status === 'blocked' ? (
                              <button type="button" disabled={busy} onClick={() => patch(c.id, { action: 'unblock' }, 'Empresa desbloqueada.')} className={LINK_BTN}>Desbloquear empresa</button>
                            ) : (
                              <button
                                type="button" disabled={busy}
                                onClick={() => window.confirm(`¿Bloquear ${c.name}? Su gente no va a poder usar el panel y se apagan el bot y el chat. El sitio, los leads y el dominio siguen andando.`) && patch(c.id, { action: 'block' }, 'Empresa bloqueada.')}
                                className={DANGER_BTN}
                              >
                                Bloquear empresa
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-col gap-2">
                        <h3 className={SECTION_TITLE}>Proyectos · consultas de {summary?.days ?? 30} días</h3>
                        {c.projects.length === 0 ? (
                          <p className="m-0 text-sm text-gray-600">Todavía no creó ningún proyecto.</p>
                        ) : (
                          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-gray-100">
                            {c.projects.map((p) => (
                              <li key={p.id} className="flex items-center justify-between gap-2 flex-wrap py-2 text-sm text-gray-900">
                                <span className="min-w-0 flex items-center gap-2 flex-wrap">
                                  <span className="font-medium">{p.name}</span>
                                  {!p.published && <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">Borrador</span>}
                                </span>
                                <span className="flex items-center gap-3 flex-wrap text-gray-600">
                                  <span>{plural(p.leads, 'consulta', 'consultas')}</span>
                                  {p.uncontacted > 0 && <span className="font-semibold text-amber-800">{p.uncontacted} sin contactar</span>}
                                  {p.upcomingVisits > 0 && <span>{plural(p.upcomingVisits, 'visita próxima', 'visitas próximas')}</span>}
                                  {p.published && (
                                    <a href={`/proyecto/${p.slug}`} target="_blank" rel="noopener noreferrer" className={LINK_BTN}>
                                      Ver sitio ↗
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setMovingProject(movingProject === p.id ? null : p.id)}
                                    className={LINK_BTN}
                                  >
                                    Pasar a otra empresa
                                  </button>
                                </span>
                                {movingProject === p.id && (
                                  <form
                                    onSubmit={(e) => { e.preventDefault(); void moveProject(p, c); }}
                                    className="basis-full flex items-center gap-2 flex-wrap"
                                  >
                                    <select
                                      value={moveTarget[p.id] ?? ''}
                                      onChange={(e) => setMoveTarget((prev) => ({ ...prev, [p.id]: e.target.value }))}
                                      required
                                      aria-label={`Empresa de destino de ${p.name}`}
                                      className={`${FIELD} flex-1 min-w-[200px]`}
                                    >
                                      <option value="" disabled>Elegí la empresa</option>
                                      {companies
                                        .filter((x) => x.status !== 'blocked' && x.id !== c.id)
                                        .slice()
                                        .sort((a, b) => a.name.localeCompare(b.name, 'es'))
                                        .map((x) => (
                                          <option key={x.id} value={x.id}>{x.name}{x.status === 'pending' ? ' (pendiente)' : ''}</option>
                                        ))}
                                    </select>
                                    <button type="submit" disabled={busy || !moveTarget[p.id]} className={PRIMARY_BTN}>Pasar</button>
                                    <button type="button" onClick={() => setMovingProject(null)} className={LINK_BTN}>Cancelar</button>
                                  </form>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="flex flex-col gap-2">
                        <h3 className={SECTION_TITLE}>Personas</h3>
                        {members.length === 0 && c.invitations.length === 0 && <p className="m-0 text-sm text-gray-600">Todavía no hay nadie. Sumá a alguien abajo.</p>}
                        <ul className="m-0 p-0 list-none flex flex-col divide-y divide-gray-100">
                          {members.map((m) => (
                            <li key={m.id} className="flex items-center justify-between gap-2 flex-wrap py-2 text-sm text-gray-900">
                              <span className="min-w-0">
                                <span className="font-medium">{m.displayName ?? m.email ?? 'Sin nombre'}</span>
                                {m.displayName && m.email && <span className="text-gray-600"> · {m.email}</span>}
                              </span>
                              <span className="flex items-center gap-1">
                                <select
                                  value={m.company?.role ?? ''}
                                  disabled={busy}
                                  onChange={(e) => isCompanyRole(e.target.value) && changeRole(m, e.target.value)}
                                  aria-label={`Rol de ${m.email ?? m.displayName ?? 'esta persona'}`}
                                  className={`${FIELD} min-h-[40px] py-1`}
                                >
                                  {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
                                </select>
                                <button type="button" disabled={busy} onClick={() => removeMember(m, c.name)} className={DANGER_BTN}>Sacar</button>
                              </span>
                            </li>
                          ))}
                          {c.invitations.map((i) => (
                            <li key={i.id} className="flex items-center justify-between gap-2 flex-wrap py-2 text-sm text-gray-900">
                              <span className="min-w-0">
                                <span className="font-medium">{i.email}</span>
                                <span className="text-gray-600"> · {roleLabel(i.role)} · invitación pendiente desde el {fmtDate(i.createdAt)}</span>
                              </span>
                              <button type="button" disabled={busy} onClick={() => cancelInvitation(i.id, i.email)} className={DANGER_BTN}>Cancelar invitación</button>
                            </li>
                          ))}
                        </ul>

                        <form
                          className="flex gap-2 flex-wrap items-center"
                          aria-label={`Agregar persona a ${c.name}`}
                          onSubmit={(e) => { e.preventDefault(); addPerson(c); }}
                        >
                          <input
                            type="email" required placeholder="mail@ejemplo.com"
                            value={addEmail[c.id] ?? ''}
                            onChange={(e) => setAddEmail((a) => ({ ...a, [c.id]: e.target.value }))}
                            aria-label={`Mail de la persona a agregar a ${c.name}`}
                            className={`${FIELD} flex-1 min-w-[220px]`}
                          />
                          <select
                            value={addRole[c.id] ?? 'editor'}
                            onChange={(e) => isCompanyRole(e.target.value) && setAddRole((r) => ({ ...r, [c.id]: e.target.value as CompanyRole }))}
                            aria-label={`Rol de la persona a agregar a ${c.name}`}
                            className={FIELD}
                          >
                            {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
                          </select>
                          <button type="submit" disabled={busy || !(addEmail[c.id] ?? '').trim()} className={PRIMARY_BTN}>Agregar</button>
                        </form>
                        <p className="m-0 text-xs text-gray-500">Si ya tiene cuenta entra directo; si no, le llega una invitación por mail.</p>
                      </div>

                      {(() => {
                        const saved = savedNotesOf(c);
                        const draft = notesDraftOf(c);
                        const hasNotes = Object.values(saved).some((v) => v !== '');
                        const dirty = (Object.keys(saved) as (keyof typeof saved)[]).some((k) => saved[k] !== draft[k]);
                        const setField = (k: keyof typeof saved, v: string) => setNoteDrafts((d) => ({ ...d, [c.id]: { ...notesDraftOf(c), [k]: v } }));
                        return (
                          <div className="flex flex-col gap-2">
                            <h3 className={SECTION_TITLE}>Notas internas</h3>
                            {!hasNotes && !noteOpen[c.id] && !dirty ? (
                              <div>
                                <button type="button" onClick={() => setNoteOpen((o) => ({ ...o, [c.id]: true }))} className={LINK_BTN}>Agregar notas</button>
                              </div>
                            ) : (
                              <form
                                className="flex flex-col gap-2"
                                aria-label={`Notas internas de ${c.name}`}
                                onSubmit={(e) => { e.preventDefault(); saveNotes(c); }}
                              >
                                <div className="flex gap-2 flex-wrap">
                                  <input
                                    type="text" maxLength={120} placeholder="Nombre de contacto" value={draft.contactName}
                                    onChange={(e) => setField('contactName', e.target.value)}
                                    aria-label={`Nombre de contacto de ${c.name}`} className={`${FIELD} flex-1 min-w-[180px]`}
                                  />
                                  <input
                                    type="email" maxLength={200} placeholder="Mail de contacto" value={draft.contactEmail}
                                    onChange={(e) => setField('contactEmail', e.target.value)}
                                    aria-label={`Mail de contacto de ${c.name}`} className={`${FIELD} flex-1 min-w-[180px]`}
                                  />
                                  <input
                                    type="tel" maxLength={50} placeholder="Teléfono de contacto" value={draft.contactPhone}
                                    onChange={(e) => setField('contactPhone', e.target.value)}
                                    aria-label={`Teléfono de contacto de ${c.name}`} className={`${FIELD} flex-1 min-w-[160px]`}
                                  />
                                </div>
                                <textarea
                                  rows={4} maxLength={4000} placeholder="Notas" value={draft.notes}
                                  onChange={(e) => setField('notes', e.target.value)}
                                  aria-label={`Notas internas de ${c.name}`}
                                  className={`${FIELD} py-2.5 w-full resize-y`}
                                />
                                <div className="flex items-center gap-3 flex-wrap">
                                  <button type="submit" disabled={busy || !dirty} className={PRIMARY_BTN}>Guardar</button>
                                  <span className="text-xs text-gray-500">Solo las ves vos.</span>
                                </div>
                              </form>
                            )}
                          </div>
                        );
                      })()}
                    </section>
                  );
                })}
              </>
            )}

            {tab === 'personas' && (
              <section className={CARD} aria-label="Personas">
                <input
                  type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por mail" aria-label="Buscar por mail" className={`${FIELD} w-full`}
                />
                {!people && <p className="m-0 text-sm text-gray-600">Cargando…</p>}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left text-gray-900">
                    <thead>
                      <tr className="text-gray-600">
                        <th className="py-2 pr-3 font-semibold">Mail</th>
                        <th className="py-2 pr-3 font-semibold">Nombre</th>
                        <th className="py-2 pr-3 font-semibold">Empresa</th>
                        <th className="py-2 pr-3 font-semibold">Alta</th>
                        <th className="py-2 pr-3 font-semibold">Último ingreso</th>
                        <th className="py-2 font-semibold"><span className="sr-only">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPeople.map((p) => (
                        <Fragment key={p.id}>
                          <tr className="border-t border-gray-200">
                            <td className="py-2 pr-3">{p.email ?? '—'}</td>
                            <td className="py-2 pr-3">{p.displayName ?? '—'}</td>
                            <td className="py-2 pr-3">
                              {p.company ? (
                                <button type="button" onClick={() => goToCompany(p.company!.id)} className="text-left text-gray-900 hover:underline">
                                  {p.company.name} · {roleLabel(p.company.role)}
                                </button>
                              ) : (
                                <span className="text-gray-600">Sin empresa</span>
                              )}
                            </td>
                            <td className="py-2 pr-3">{fmtDate(p.createdAt)}</td>
                            <td className="py-2 pr-3">{fmtDate(p.lastSignInAt)}</td>
                            <td className="py-2 text-right">
                              {!p.company && p.email && assigning !== p.id && (
                                <button
                                  type="button"
                                  onClick={() => { setAssigning(p.id); setAssignCompany(''); setAssignRole('editor'); }}
                                  className={`${LINK_BTN} whitespace-nowrap`}
                                >
                                  Sumar a empresa
                                </button>
                              )}
                            </td>
                          </tr>
                          {assigning === p.id && (
                            <tr>
                              <td colSpan={6} className="pb-3">
                                <form
                                  className="flex gap-2 flex-wrap items-center rounded-[10px] bg-gray-50 p-3"
                                  aria-label={`Sumar a ${p.email} a una empresa`}
                                  onSubmit={(e) => { e.preventDefault(); assignPerson(p); }}
                                >
                                  <select
                                    value={assignCompany}
                                    onChange={(e) => setAssignCompany(e.target.value)}
                                    required
                                    aria-label="Empresa"
                                    className={`${FIELD} flex-1 min-w-[200px]`}
                                  >
                                    <option value="" disabled>Elegí la empresa</option>
                                    {companies
                                      .filter((c) => c.status !== 'blocked')
                                      .slice()
                                      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
                                      .map((c) => (
                                        <option key={c.id} value={c.id}>{c.name}{c.status === 'pending' ? ' (pendiente)' : ''}</option>
                                      ))}
                                  </select>
                                  <select
                                    value={assignRole}
                                    onChange={(e) => isCompanyRole(e.target.value) && setAssignRole(e.target.value)}
                                    aria-label="Rol"
                                    className={FIELD}
                                  >
                                    {COMPANY_ROLES.map((r) => <option key={r} value={r}>{COMPANY_ROLE_LABELS[r]}</option>)}
                                  </select>
                                  <button type="submit" disabled={busy || !assignCompany} className={PRIMARY_BTN}>Sumar</button>
                                  <button type="button" onClick={() => setAssigning(null)} className={LINK_BTN}>Cancelar</button>
                                </form>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                {people && filteredPeople.length === 0 && <p className="m-0 text-sm text-gray-600">Nadie coincide con la búsqueda.</p>}
              </section>
            )}

            {tab === 'soporte' && support && (
              <section className={CARD} aria-label="Registro de soporte">
                <h2 className="m-0 text-lg font-semibold text-gray-900">Registro de soporte</h2>
                <p className="m-0 text-sm text-gray-600">Cada vez que entraste a una empresa como soporte. Cada sesión dura 2 horas.</p>
                {support.log.length === 0 ? (
                  <p className="m-0 text-sm text-gray-600">Todavía no entraste a ninguna empresa.</p>
                ) : (
                  <ul className="m-0 p-0 list-none flex flex-col divide-y divide-gray-100">
                    {support.log.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 flex-wrap py-2 text-sm text-gray-900">
                        <span className="font-medium">{r.companyName ?? 'Empresa borrada'}</span>
                        <span className="text-gray-600">
                          entró {fmtDateTime(r.startedAt)} · {supportOutcome(r, support.active?.id ?? null)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {tab === 'ia' && <AiUsageTab get={get} />}

            {tab === 'conflictos' && conflicts.length > 0 && (
              <section className={CARD} aria-label="Conflictos">
                <h2 className="m-0 text-lg font-semibold text-gray-900">Conflictos de la migración</h2>
                <p className="m-0 text-sm text-gray-600">Roles por proyecto que la migración no pudo pasar a la empresa.</p>
                <ul className="m-0 p-0 list-none flex flex-col gap-2.5">
                  {conflicts.map((k) => (
                    <li key={`${k.userId}-${k.projectId}`} className="text-sm text-gray-900">
                      <strong className="font-semibold">{k.email ?? k.userId}</strong>
                      {' · '}proyecto {k.projectName ?? k.projectId ?? '—'}
                      {' · '}empresa {k.companyName ?? '—'}
                      {k.previousRole && <span className="text-gray-600"> · rol anterior: {k.previousRole}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

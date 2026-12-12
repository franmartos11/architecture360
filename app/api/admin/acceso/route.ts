import { NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';
import { isCompanyRole, type CompanyRole } from '@/lib/company-roles';
import type { AccessState } from '@/lib/access-gate';
import { getVerifierNumber, trialWaLink } from '@/lib/trial-whatsapp';

type TrialInfo = { code: string; expiresAt: string; waLink: string; result: null | 'numero_usado' | 'ya_tiene_empresa' };

const STATES: readonly AccessState[] = ['approved', 'pending', 'blocked', 'none', 'trial', 'trial_expired'];

// Estado de acceso de la cuenta para la pantalla /admin/acceso: estado de la
// empresa (RPC my_access_state), su nombre y las invitaciones pendientes al mail.
export async function GET() {
  const user = await getRequestUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const supabase = await createClient();

  // Si la RPC falla no se asume "none": una caída no tiene que mostrarle el
  // formulario de pedir acceso a quien ya tiene empresa.
  const { data: access, error: accessError } = await supabase.rpc('my_access_state');
  if (accessError || !access) return serverError(accessError ?? new Error('my_access_state vacío'));
  // Un estado que no conocemos es un error, no "sin empresa" (no mostrar el formulario de pedir acceso).
  if (!(STATES as readonly unknown[]).includes(access.state)) {
    return serverError(new Error(`my_access_state devolvió un estado desconocido: ${String(access.state)}`));
  }
  const state = access.state as AccessState;

  let company: { name: string } | null = null;
  if (access.company_id) {
    const { data } = await supabase.from('companies').select('name').eq('id', access.company_id).maybeSingle();
    if (data?.name) company = { name: data.name };
  }

  // Con el mail sin confirmar no se muestran invitaciones: cualquiera podría
  // crear una cuenta con un mail ajeno y aceptar lo que le mandaron a otro.
  const email = user.email_confirmed_at ? user.email?.trim().toLowerCase() : undefined;
  let invitations: { id: string; companyName: string; role: CompanyRole }[] = [];
  if (email) {
    const { data: rows, error } = await supabase
      .from('company_invitations')
      .select('id, company_id, role')
      .eq('email', email)
      .eq('status', 'pending');
    if (error) return serverError(error);

    const pendientes = (rows ?? []).filter((r) => isCompanyRole(r.role));
    if (pendientes.length > 0) {
      // La política de companies solo deja leer la propia: el nombre de la
      // empresa que invita se trae con service role.
      const ids = [...new Set(pendientes.map((r) => r.company_id as string))];
      const { data: empresas, error: empresasError } = await createAdminClient().from('companies').select('id, name').in('id', ids);
      if (empresasError) return serverError(empresasError);
      const nombres = new Map((empresas ?? []).map((c) => [c.id as string, c.name as string]));
      invitations = pendientes.map((r) => ({
        id: r.id as string,
        companyName: nombres.get(r.company_id as string) ?? 'Una empresa',
        role: r.role as CompanyRole,
      }));
    }
  }

  // Prueba en curso de quien todavía no tiene empresa: el último código, vigente
  // o con resultado (la página lo consulta hasta que el bot lo usa).
  let trial: TrialInfo | null = null;
  if (state === 'none') {
    const admin = createAdminClient();
    const { data: row, error: trialError } = await admin
      .from('trial_codes')
      .select('code, expires_at, used_at, result')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (trialError) return serverError(trialError);
    const vigente = row && (row.used_at || new Date(row.expires_at).getTime() > Date.now());
    if (row && vigente) {
      const numero = await getVerifierNumber(admin);
      if (numero) {
        const result = row.result === 'numero_usado' || row.result === 'ya_tiene_empresa' ? row.result : null;
        trial = { code: row.code, expiresAt: row.expires_at, waLink: trialWaLink(numero, row.code), result };
      }
    }
  }

  return NextResponse.json({ state, company, invitations, trial });
}

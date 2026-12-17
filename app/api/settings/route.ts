import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { requireProjectAccess, resolveRequestedProjectId, resolveActiveProjectId } from '@/lib/supabase/require-project-access';
import { parseJsonBody } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { financingPlansSchema, parseStoredPlans } from '@/lib/financing';
import { isLocale } from '@/lib/i18n/locales';
import { localizarPlanes } from '@/lib/i18n/contenido/localizar';
import type { TraduccionGuardada } from '@/types';
import { RATE_TYPES, SIMULATOR_CURRENCIES, SIMULATOR_DEFAULTS, type RateType, type SimulatorCurrency } from '@/lib/mortgage';

const DEFAULTS = { ...SIMULATOR_DEFAULTS, financingPlans: [] };

// Cualquier subconjunto: se actualiza solo lo que llega (guardar el simulador
// hipotecario no pisa los planes de pago en pozo y viceversa).
const calculatorSettingsSchema = z.object({
  interestRate: z.number().min(0).max(1000).optional(),
  rateType: z.enum(['TNA', 'TEA']).optional(),
  maxInstallments: z.number().int().min(1).max(600).optional(),
  downPaymentMode: z.enum(['pct', 'amount']).optional(),
  minDownPayment: z.number().min(0).max(100).optional(),
  minDownPaymentAmount: z.number().min(0).max(1e12).optional(),
  // null = la moneda de las unidades.
  currency: z.enum(['USD', 'ARS']).nullable().optional(),
  financingPlans: financingPlansSchema.optional(),
}).refine(b => Object.values(b).some(v => v !== undefined), { message: 'Nada para guardar' });

// '*': las columnas del simulador configurable (2026-12-17) pueden no estar
// todavía en una base sin el SQL; leer todo no falla y toSettings completa.
const SETTINGS_COLUMNS = '*';

type SettingsRow = {
  interest_rate: number | string;
  max_years: number;
  min_down_payment: number | string;
  financing_plans?: unknown;
  rate_type?: string | null;
  max_installments?: number | null;
  down_payment_mode?: string | null;
  min_down_payment_amount?: number | string | null;
  currency?: string | null;
};

function toSettings(row: SettingsRow) {
  return {
    interestRate: Number(row.interest_rate),
    rateType: RATE_TYPES.includes(row.rate_type as RateType) ? (row.rate_type as RateType) : 'TNA',
    // Antes del SQL nuevo el plazo estaba en años.
    maxInstallments: row.max_installments ? Number(row.max_installments) : Number(row.max_years) * 12,
    downPaymentMode: row.down_payment_mode === 'amount' ? 'amount' as const : 'pct' as const,
    minDownPayment: Number(row.min_down_payment),
    minDownPaymentAmount: Number(row.min_down_payment_amount ?? 0),
    currency: SIMULATOR_CURRENCIES.includes(row.currency as SimulatorCurrency) ? (row.currency as SimulatorCurrency) : null,
    financingPlans: parseStoredPlans(row.financing_plans),
  };
}

// Pública — la usan las calculadoras del sitio (sin sesión de admin) con
// ?projectSlug= explícito, y el panel de admin (con sesión, sin slug) que
// necesita el proyecto activo — de ahí resuelve por cookie en vez de slug.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const slug = searchParams.get('projectSlug');

  const supabase = await createClient();

  let projectId: string | null;
  if (slug) {
    const { data: project } = await supabase.from('projects').select('id').eq('slug', slug).maybeSingle();
    projectId = project?.id ?? null;
  } else {
    projectId = await resolveActiveProjectId();
  }
  if (!projectId) return NextResponse.json(DEFAULTS);

  const { data, error } = await supabase
    .from('calculator_settings')
    .select(SETTINGS_COLUMNS)
    .eq('project_id', projectId)
    .maybeSingle();

  // Un error (p. ej. la base sin la columna financing_plans) no puede pasar
  // por "proyecto sin configuración" sin dejar rastro.
  if (error) console.error('[settings] no se pudo leer la calculadora', error);
  if (!data) return NextResponse.json(DEFAULTS);

  const settings = toSettings(data as SettingsRow);
  // El sitio en otro idioma (?locale=en): nombre y nota de los planes traducidos.
  const locale = searchParams.get('locale');
  if (slug && isLocale(locale) && locale !== 'es' && settings.financingPlans.length) {
    const { data: traducciones, error: errorTr } = await supabase
      .from('content_translations')
      .select('locale, clave, fuente_hash, texto')
      .eq('project_id', projectId)
      .eq('locale', locale)
      .like('clave', 'plan:%');
    if (errorTr) console.error('[settings] no se pudieron leer las traducciones', errorTr);
    settings.financingPlans = localizarPlanes(settings.financingPlans, (traducciones ?? []) as TraduccionGuardada[], locale);
  }
  return NextResponse.json(settings);
}

// Solo el dueño del proyecto activo (mismo patrón que el resto del admin).
export async function POST(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  const access = await requireProjectAccess(projectId);
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const { supabase } = access;

  const parsed = await parseJsonBody(request, calculatorSettingsSchema);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;

  const row: Record<string, unknown> = { project_id: projectId };
  if (body.interestRate !== undefined) row.interest_rate = body.interestRate;
  if (body.rateType !== undefined) row.rate_type = body.rateType;
  if (body.maxInstallments !== undefined) {
    row.max_installments = body.maxInstallments;
    // La columna vieja sigue al día para lo que todavía la lea (bot sin reiniciar).
    row.max_years = Math.max(1, Math.ceil(body.maxInstallments / 12));
  }
  if (body.downPaymentMode !== undefined) row.down_payment_mode = body.downPaymentMode;
  if (body.minDownPayment !== undefined) row.min_down_payment = body.minDownPayment;
  if (body.minDownPaymentAmount !== undefined) row.min_down_payment_amount = body.minDownPaymentAmount;
  if (body.currency !== undefined) row.currency = body.currency;
  if (body.financingPlans !== undefined) row.financing_plans = body.financingPlans;

  const { data, error } = await supabase
    .from('calculator_settings')
    .upsert(row)
    .select(SETTINGS_COLUMNS)
    .single();

  if (error) return serverError(error);
  return NextResponse.json({ success: true, settings: toSettings(data as SettingsRow) });
}

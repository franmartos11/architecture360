import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

/** 'cupo' = más proyectos; 'pasar_a_cliente' = una prueba que quiere seguir como cliente. */
export type QuotaRequestTipo = 'cupo' | 'pasar_a_cliente';

/** Un pedido de más cupo que todavía no revisó la plataforma. */
export interface QuotaRequest {
  id: string;
  requestedMax: number;
  note: string | null;
  createdAt: string;
}

/**
 * El pedido de cupo pendiente de la empresa, si hay (uno a la vez). Lo usan
 * GET /api/admin/empresa/cupo y la ficha de Equipo, que llega con él para que
 * el formulario no cambie después de aparecer. Por defecto mira los pedidos de
 * cupo; la banda de la prueba pide los de pasar a cliente. Tira el error de la base.
 */
export async function loadPendingQuotaRequest(companyId: string, tipo: QuotaRequestTipo = 'cupo'): Promise<QuotaRequest | null> {
  const { data, error } = await createAdminClient()
    .from('company_quota_requests')
    .select('id, requested_max, note, created_at')
    .eq('company_id', companyId)
    .eq('status', 'pending')
    .eq('tipo', tipo)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    id: data.id as string,
    requestedMax: data.requested_max as number,
    note: (data.note as string | null) ?? null,
    createdAt: data.created_at as string,
  };
}

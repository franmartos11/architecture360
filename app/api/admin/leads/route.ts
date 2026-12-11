import { NextResponse } from 'next/server';
import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { serverError } from '@/lib/api-errors';
import { z } from 'zod';
import { LEAD_COLUMNS } from '@/lib/lead-columns';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { buscarRelacionadas } from '@/lib/lead-duplicados';
import type { Lead } from '@/types';

export async function GET(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  const access = await requireProjectAccess(projectId, { minRole: 'gestor' });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const { supabase } = access;

  // ?count=1&since=<ms> → solo cuántos leads entraron después de `since` (el
  // badge del sidebar lo pide cada 30 s: antes bajaba la lista entera y la
  // contaba en el navegador).
  const url = new URL(request.url);
  if (url.searchParams.get('count') === '1') {
    const since = Number(url.searchParams.get('since') ?? 0);
    const sinceIso = new Date(Number.isFinite(since) && since > 0 ? since : 0).toISOString();
    const { count, error: countError } = await supabase
      .from('leads')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', projectId)
      .gt('created_at', sinceIso);
    if (countError) {
      console.error('[leads] no se pudo contar', countError);
      return NextResponse.json({ error: 'No se pudieron contar los leads.' }, { status: 500 });
    }
    return NextResponse.json({ count: count ?? 0 });
  }

  // ?id=<uuid> → ese lead ({ lead }), aunque esté descartado (el link ?lead= del tablero).
  const id = url.searchParams.get('id');
  if (id !== null) {
    if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: 'Id inválido.' }, { status: 400 });
    const { data, error } = await supabase.from('leads').select(LEAD_COLUMNS).eq('project_id', projectId).eq('id', id).maybeSingle();
    if (error) return serverError(error);
    if (!data) return NextResponse.json({ error: 'Lead no encontrado' }, { status: 404 });
    return NextResponse.json({ lead: data });
  }

  // ?relacionadas=<uuid> → las otras consultas de la misma persona en el
  // proyecto ({ leads }), mismo teléfono o mail, de la más nueva a la más vieja
  // (la ficha del tablero). Ver lib/lead-duplicados.ts.
  const relacionadas = url.searchParams.get('relacionadas');
  if (relacionadas !== null) {
    if (!z.uuid().safeParse(relacionadas).success) return NextResponse.json({ error: 'Id inválido.' }, { status: 400 });
    try {
      const { data, error } = await supabase.from('leads').select('id, phone, email').eq('project_id', projectId).eq('id', relacionadas).maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ error: 'Lead no encontrado' }, { status: 404 });
      const lead = data as { id: string; phone: string | null; email: string | null };
      const mapa = await buscarRelacionadas<Lead>(supabase, [projectId], [lead], LEAD_COLUMNS);
      return NextResponse.json({ leads: mapa.get(lead.id) ?? [] });
    } catch (e) {
      return serverError(e);
    }
  }

  // ?con_charla=1 → los leads que salieron de una charla del bot (Conversaciones
  // los une a cada chat): los que la tienen anotada y los que la charla apunta.
  // Crecen con los chats, no con los formularios; igual se traen de a 1000.
  if (url.searchParams.get('con_charla') === '1') {
    try {
      const [linked, convs] = await Promise.all([
        fetchAll((from, to) => supabase.from('leads').select(LEAD_COLUMNS).eq('project_id', projectId).not('wa_conversacion_id', 'is', null).order('id').range(from, to)),
        fetchAll<{ lead_id: string }>((from, to) => supabase.from('wa_conversaciones').select('lead_id').eq('project_id', projectId).not('lead_id', 'is', null).order('id').range(from, to)),
      ]);
      const have = new Set(linked.map((l) => (l as { id: string }).id));
      const missing = [...new Set(convs.map((c) => c.lead_id))].filter((lid) => !have.has(lid));
      const extra: unknown[] = [];
      for (let i = 0; i < missing.length; i += 200) {
        const { data, error } = await supabase.from('leads').select(LEAD_COLUMNS).eq('project_id', projectId).in('id', missing.slice(i, i + 200));
        if (error) throw error;
        extra.push(...(data ?? []));
      }
      return NextResponse.json([...linked, ...extra]);
    } catch (e) {
      return serverError(e);
    }
  }

  // Sin más: los más recientes que no están descartados (?limit=, hasta 200;
  // 50 si no viene). La lista entera ya no se baja: el tablero pagina en
  // /api/admin/leads/tablero y el CSV sale de /api/admin/leads/exportar.
  const wanted = Number(url.searchParams.get('limit') ?? 50);
  const limit = Number.isInteger(wanted) && wanted > 0 ? Math.min(wanted, 200) : 50;
  const { data, error } = await supabase
    .from('leads')
    .select(LEAD_COLUMNS)
    .eq('project_id', projectId)
    .is('discarded_at', null)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) return serverError(error);
  return NextResponse.json(data ?? []);
}

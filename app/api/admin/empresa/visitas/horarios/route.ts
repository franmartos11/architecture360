import { NextResponse } from 'next/server';
import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { serverError } from '@/lib/api-errors';
import { slotTimes, SCHEDULE_MINUTES } from '@/lib/visit-schedule';
import { instanteAR } from '@/lib/whatsapp-bot/visitas';

// Horarios de un día para agendar una visita: la agenda del bot si el proyecto la
// tiene activa, si no de 9 a 19 h cada 30 min. Marca los que se pisan con otra visita
// agendada/confirmada y deja afuera los que ya pasaron. ?project=<id>&date=YYYY-MM-DD&minutes=30|45|60
export async function GET(request: Request) {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;

  const params = new URL(request.url).searchParams;
  const projectId = params.get('project') ?? '';
  const date = params.get('date') ?? '';
  const minutes = Number(params.get('minutes') ?? 30);
  const first = instanteAR(date, '00:00');
  if (!first || !(SCHEDULE_MINUTES as readonly number[]).includes(minutes)) {
    return NextResponse.json({ error: 'Fecha o duración inválida.' }, { status: 400 });
  }

  try {
    const projects = await companyProjects(access.working.company.id);
    if (!projects.some((p) => p.id === projectId)) return NextResponse.json({ error: 'Proyecto no encontrado.' }, { status: 404 });

    const admin = createAdminClient();
    const bot = await admin.from('wa_bots').select('visitas').eq('project_id', projectId).maybeSingle();
    if (bot.error) throw bot.error;
    const dayEnd = new Date(first.getTime() + 24 * 3_600_000);
    const busy = await admin
      .from('wa_visitas').select('inicio, fin')
      .eq('project_id', projectId).in('estado', ['agendada', 'confirmada'])
      .lt('inicio', dayEnd.toISOString()).gt('fin', first.toISOString());
    if (busy.error) throw busy.error;
    const taken = (busy.data ?? []).map((v) => ({ s: new Date(v.inicio as string).getTime(), e: new Date(v.fin as string).getTime() }));

    const now = Date.now();
    const slots = slotTimes((bot.data as { visitas?: unknown } | null)?.visitas ?? null, date, minutes)
      .map((time) => {
        const s = instanteAR(date, time)!.getTime();
        const e = s + minutes * 60_000;
        return { time, start: s, taken: taken.some((t) => s < t.e && t.s < e) };
      })
      .filter((x) => x.start > now)
      .map(({ time, taken: t }) => ({ time, taken: t }));
    return NextResponse.json({ slots });
  } catch (e) {
    return serverError(e, 'No se pudieron cargar los horarios.');
  }
}

import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { serverError } from '@/lib/api-errors';
import { currentMonth, monthRange, summarizeAiUsage, type AiUsageRow } from '@/lib/platform-ai-usage';

// Gasto de IA del mes por empresa. Solo el admin global lo ve.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md (5)

export async function GET(request: Request) {
  const user = await requirePlatformAdmin();
  if (!user) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  const month = new URL(request.url).searchParams.get('month') ?? currentMonth(new Date());
  const range = monthRange(month);
  if (!range) return NextResponse.json({ error: 'Mes inválido' }, { status: 400 });

  const admin = createAdminClient();
  try {
    const [rows, projects, companies] = await Promise.all([
      fetchAll<AiUsageRow>((from, to) =>
        admin
          .from('wa_uso_ia')
          .select('project_id, origen, modelo, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens')
          .gte('created_at', range.start)
          .lt('created_at', range.end)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
      ),
      fetchAll<{ id: string; name: string; company_id: string | null }>((from, to) =>
        admin.from('projects').select('id, name, company_id').order('id', { ascending: true }).range(from, to),
      ),
      fetchAll<{ id: string; name: string }>((from, to) =>
        admin.from('companies').select('id, name').order('id', { ascending: true }).range(from, to),
      ),
    ]);

    const summary = summarizeAiUsage({
      rows,
      projects: projects.flatMap((p) => (p.company_id ? [{ id: p.id, name: p.name, companyId: p.company_id }] : [])),
      companies,
    });
    return NextResponse.json({ month, ...summary });
  } catch (error) {
    return serverError(error);
  }
}

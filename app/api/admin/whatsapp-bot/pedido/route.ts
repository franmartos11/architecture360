import { NextResponse } from 'next/server';
import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { PedidoBot } from '@/lib/whatsapp-bot/esquemas';
import { asignarHostPorDefecto } from '@/lib/whatsapp-bot/host-default';
import { serverError } from '@/lib/api-errors';

export async function POST(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
  // Vincular, desvincular o reiniciar el número: administrador en adelante.
  const access = await requireProjectAccess(projectId, { minRole: 'administrador' });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const { supabase, user } = access;

  const parsed = PedidoBot.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 });

  // Vincular un número es de clientes: una prueba (vigente o vencida) no lo hace.
  if (parsed.data.pedido === 'conectar') {
    const { data: enPrueba } = await supabase.rpc('public_project_trial', { p_project_id: projectId });
    if (enPrueba === true) {
      return NextResponse.json({ error: 'Conectar tu WhatsApp está disponible al pasar a cliente.' }, { status: 403 });
    }
  }

  const { data: existente } = await supabase
    .from('wa_bots')
    .select('id, host_permitido')
    .eq('project_id', projectId)
    .maybeSingle();
  const campos = { pedido: parsed.data.pedido, pedido_at: new Date().toISOString() };
  const query = existente
    ? supabase.from('wa_bots').update(campos).eq('id', existente.id)
    : supabase.from('wa_bots').insert({ ...campos, project_id: projectId, vendedor_user_id: user.id });
  const { data, error } = await query.select('id, pedido, pedido_at').single();
  if (error) return serverError(error);
  // Vincular un bot sin máquina: le asigna la de este deploy, si hay.
  if (!existente?.host_permitido) await asignarHostPorDefecto(data.id);
  return NextResponse.json(data);
}

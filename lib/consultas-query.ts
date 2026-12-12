// Lo que se le pide a la carga de Consultas para unos filtros (siempre en el mismo
// orden). Lo arman igual la página (servidor, para llegar con la bandeja) y la vista
// (para saber que esa bandeja ya la tiene y no pedirla de nuevo al montar).
export function consultasQuery(f: { project: string; responsable: string; stage: string; q: string; orden: string; paso?: string }): URLSearchParams {
  const params = new URLSearchParams();
  if (f.project) params.set('project', f.project);
  if (f.responsable) params.set('responsable', f.responsable);
  if (f.stage !== 'all') params.set('status', f.stage); // incluye 'descartadas'
  if (f.q) params.set('q', f.q);
  if (f.orden === 'viejas' || f.orden === 'recientes') params.set('orden', f.orden); // '' = el de la pestaña
  if (f.paso) params.set('paso', f.paso); // próximo paso vencido u hoy
  return params;
}

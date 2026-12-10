// Trae todas las filas de a 1000: PostgREST corta en 1000 por pedido.
// `page(from, to)` arma la consulta con .range(from, to) y un .order estable.
export const FETCH_ALL_PAGE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

export async function fetchAll<T>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += FETCH_ALL_PAGE) {
    const { data, error } = await page(from, from + FETCH_ALL_PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < FETCH_ALL_PAGE) return rows;
  }
}

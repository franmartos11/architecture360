// Esqueleto de Visitas mientras el servidor arma los datos: la línea de arriba, la grilla de
// la semana (una columna por día; un solo día en el celular) y "Consultas sin visita".
export default function Loading() {
  return (
    <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]" aria-hidden="true">
      <div className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-7 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="h-6 w-72 max-w-full rounded-lg bg-gray-100 animate-pulse" />
          </div>
          <div className="h-11 w-72 max-w-full rounded-xl bg-gray-100 animate-pulse" />
        </div>
        <div className="flex flex-wrap gap-5 items-start">
          <div className="flex-[3_1_620px] min-w-0 rounded-2xl border border-gray-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
              <div className="h-11 sm:h-9 w-40 rounded-lg bg-gray-100 animate-pulse" />
              <div className="h-5 w-40 rounded bg-gray-100 animate-pulse" />
            </div>
            <div className="grid grid-cols-[56px_minmax(0,1fr)] sm:grid-cols-[56px_repeat(7,minmax(0,1fr))]">
              <div className="h-[484px] border-r border-gray-100" />
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className={`${i > 0 ? 'max-sm:hidden ' : ''}border-l border-gray-100 p-1.5 flex flex-col gap-1.5`}>
                  <div className="h-6 rounded bg-gray-100 animate-pulse" />
                  {i % 2 === 0 && <div className="mt-10 h-12 rounded-md bg-gray-100 animate-pulse" />}
                </div>
              ))}
            </div>
          </div>
          <div className="flex-[1_1_300px] min-w-0 h-72 rounded-2xl bg-gray-100 animate-pulse" />
        </div>
      </div>
    </div>
  );
}

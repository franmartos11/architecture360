// Esqueleto de Consultas mientras el servidor arma los datos: la línea de arriba, la bandeja
// (filtros y filas) y el detalle a la derecha desde `xl`.
export default function Loading() {
  return (
    <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]" aria-hidden="true">
      <div className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-7 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="h-6 w-40 rounded-lg bg-gray-100 animate-pulse" />
          </div>
          <div className="h-11 sm:h-10 w-40 rounded-xl bg-gray-100 animate-pulse" />
        </div>
        <div className="grid gap-4 xl:grid-cols-[400px_minmax(0,1fr)] items-start">
          <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
            <div className="p-3 flex flex-col gap-2.5 border-b border-gray-100">
              {/* Las etapas, en dos renglones como la bandeja */}
              <div className="h-[78px] rounded-[10px] bg-gray-100 animate-pulse" />
              <div className="flex gap-2">
                <div className="h-11 flex-1 rounded-lg bg-gray-100 animate-pulse" />
                <div className="h-11 w-20 rounded-lg bg-gray-100 animate-pulse" />
                <div className="h-11 w-11 rounded-lg bg-gray-100 animate-pulse" />
              </div>
            </div>
            <div className="h-10 border-b border-gray-100" />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex gap-3 px-4 py-3.5 border-t border-gray-100 first:border-t-0">
                <div className="size-8 shrink-0 rounded-full bg-gray-100 animate-pulse" />
                <div className="flex-1 flex flex-col gap-2">
                  <div className="h-4 w-2/3 rounded bg-gray-100 animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-gray-100 animate-pulse" />
                </div>
              </div>
            ))}
          </div>
          <div className="max-xl:hidden h-96 rounded-2xl bg-gray-100 animate-pulse" />
        </div>
      </div>
    </div>
  );
}

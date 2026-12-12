// Esqueleto del tablero mientras el servidor arma los datos, con la misma forma
// que la página (encabezado, dos columnas y las tablas de abajo), así nada salta
// cuando llegan.
export default function Loading() {
  const block = 'rounded-2xl bg-gray-100 animate-pulse';
  return (
    <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]" aria-hidden="true">
      <div className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-8 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="h-7 w-80 max-w-full rounded-lg bg-gray-100 animate-pulse" />
          <div className="flex gap-2">
            <div className="h-9 w-56 rounded-lg bg-gray-100 animate-pulse" />
            <div className="h-9 w-36 rounded-lg bg-gray-100 animate-pulse" />
          </div>
        </div>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          <div className="flex flex-col gap-5 lg:flex-1 lg:min-w-0">
            <div className={`h-96 ${block}`} />
            <div className={`h-64 ${block}`} />
          </div>
          <div className="flex flex-col gap-5 lg:w-[340px] lg:shrink-0">
            <div className={`h-80 ${block}`} />
            <div className={`h-64 ${block}`} />
          </div>
        </div>
        <div className={`h-56 ${block}`} />
        <div className={`h-56 ${block}`} />
      </div>
    </div>
  );
}

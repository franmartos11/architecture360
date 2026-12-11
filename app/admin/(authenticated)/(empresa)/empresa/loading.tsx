// Esqueleto de Mi empresa mientras el servidor arma los datos: la línea de arriba, la lista de
// personas y, desde `xl`, el cupo y la empresa a la derecha.
export default function Loading() {
  return (
    <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]" aria-hidden="true">
      <div className="max-w-[1240px] mx-auto px-4 py-6 sm:px-8 sm:py-8 flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <div className="h-6 w-80 max-w-full rounded-lg bg-gray-100 animate-pulse" />
        </div>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px] items-start">
          <div className="h-80 rounded-2xl bg-gray-100 animate-pulse" />
          <div className="max-xl:hidden h-72 rounded-2xl bg-gray-100 animate-pulse" />
        </div>
      </div>
    </div>
  );
}

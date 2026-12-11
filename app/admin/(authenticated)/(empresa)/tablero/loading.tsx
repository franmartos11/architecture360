// Esqueleto del tablero mientras el servidor arma los datos: resumen de la empresa, fila de números y dos tarjetas.
export default function Loading() {
  return (
    <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]" aria-hidden="true">
      <div className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-8 flex flex-col gap-5">
        <div className="h-6 w-72 max-w-full rounded-lg bg-gray-100 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl bg-gray-100 animate-pulse" />)}
        </div>
        <div className="grid lg:grid-cols-2 gap-5">
          <div className="h-72 rounded-xl bg-gray-100 animate-pulse" />
          <div className="h-72 rounded-xl bg-gray-100 animate-pulse" />
        </div>
      </div>
    </div>
  );
}

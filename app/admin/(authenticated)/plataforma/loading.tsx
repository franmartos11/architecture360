// Esqueleto de Plataforma mientras el servidor arma los datos (va dentro del layout, que ya trae el menú y el <main>).
export default function Loading() {
  return (
    <div className="flex flex-col gap-6" aria-hidden="true">
      <div className="flex flex-col gap-2">
        <div className="h-6 w-64 max-w-full rounded-lg bg-gray-100 animate-pulse" />
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl bg-gray-100 animate-pulse" />)}
      </div>
      <div className="h-72 rounded-2xl bg-gray-100 animate-pulse" />
    </div>
  );
}

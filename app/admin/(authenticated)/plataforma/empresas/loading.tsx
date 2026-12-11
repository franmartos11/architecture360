// Esqueleto del detalle mientras llega la empresa elegida. Va en la columna del
// detalle de EmpresasShell: el layout (título y lista) ya está pintado y no se
// vuelve a armar al pasar de una empresa a otra, así que acá solo va el detalle.
export default function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      <div className="h-36 rounded-2xl bg-gray-100 animate-pulse" />
      <div className="h-20 rounded-2xl bg-gray-100 animate-pulse" />
      <div className="h-64 rounded-2xl bg-gray-100 animate-pulse" />
    </div>
  );
}

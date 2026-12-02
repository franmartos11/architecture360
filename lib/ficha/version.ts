import { createHash } from 'node:crypto';
import type { FichaContent } from './content';

// Versión de una ficha: huella de todo lo que se dibuja en el PDF. Entra todo
// FichaContent (textos, precio con su fecha, QR con el ref de la inmobiliaria,
// colores) y las URLs de las imágenes; las subidas tienen nombre único
// (app/api/admin/upload), así que cambiar una foto cambia su URL. También el
// commit desplegado: si cambia el diseño del PDF, cambian todas las versiones.
//
// La ruta de la ficha la pone en el link (?v=) y ese link se guarda en la red
// de Vercel: mientras no cambie nada, las descargas siguientes no vuelven a
// armar el PDF. Como el precio lleva la fecha del día, cada ficha se arma a lo
// sumo una vez por día.

const DEPLOY = process.env.VERCEL_GIT_COMMIT_SHA ?? 'local';

export function fichaVersion(content: FichaContent): string {
  return createHash('sha256').update(DEPLOY).update('\0').update(JSON.stringify(content)).digest('hex').slice(0, 16);
}

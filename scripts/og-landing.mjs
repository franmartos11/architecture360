// Genera public/og-atrium.jpg (1200×630): la imagen que se ve al compartir el
// link de Atrium por WhatsApp, LinkedIn, etc. Se arma en HTML con la
// tipografía de la marca (Archivo, app/fonts) y la foto del hero, y se exporta
// con el Chrome de puppeteer. Es un archivo fijo: no cuesta nada servirlo.
// JPG y no PNG para que pese menos de 300 KB: WhatsApp no muestra vistas
// previas de imágenes pesadas.
//
//   pnpm og:landing
//
// Volver a correrlo si cambia el título de la landing o la foto.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const b64 = (ruta) => readFileSync(raiz + ruta).toString('base64');

const archivo = b64('app/fonts/archivo.woff2');
const montserrat = b64('app/fonts/montserrat.woff2');
const foto = b64('public/tours/sample-pano.png');

const html = `<!DOCTYPE html>
<html><head><style>
  @font-face { font-family: Archivo; src: url(data:font/woff2;base64,${archivo}) format('woff2'); font-weight: 500 900; }
  @font-face { font-family: Montserrat; src: url(data:font/woff2;base64,${montserrat}) format('woff2'); font-weight: 100 900; }
  * { margin: 0; box-sizing: border-box; }
  body { width: 1200px; height: 630px; background: #F5F6F3; font-family: Montserrat, sans-serif; color: #1B1E1C;
         display: grid; grid-template-columns: 1fr 470px; overflow: hidden; }
  .texto { padding: 64px 56px 56px 72px; display: flex; flex-direction: column; justify-content: space-between; }
  .marca { display: flex; align-items: center; gap: 14px; font-family: Archivo; font-weight: 800; font-size: 30px; letter-spacing: -0.02em; }
  .logo { width: 46px; height: 46px; border-radius: 12px; background: #83978C; color: #1B1E1C; display: grid; place-items: center; font-size: 24px; }
  h1 { font-family: Archivo; font-weight: 800; font-size: 62px; line-height: 1.02; letter-spacing: -0.035em; }
  p { font-size: 23px; line-height: 1.4; color: #5C625E; max-width: 560px; }
  .foto { position: relative; background: url(data:image/png;base64,${foto}) center / cover; }
  .ficha { position: absolute; left: -40px; bottom: 56px; width: 300px; background: #fff; border: 1px solid #DFE3DE;
           border-radius: 18px; padding: 20px 22px; box-shadow: 0 24px 50px -28px rgba(27,30,28,.45); }
  .fila { display: flex; justify-content: space-between; align-items: baseline; }
  .cod { font-family: Archivo; font-weight: 800; font-size: 24px; }
  .chip { background: #E4E9E6; color: #37463F; border-radius: 999px; padding: 4px 12px; font-size: 15px; }
  .det { font-size: 16px; color: #5C625E; margin: 8px 0 14px; }
  .precio { font-family: Archivo; font-weight: 800; font-size: 28px; letter-spacing: -0.02em; border-top: 1px solid #DFE3DE; padding-top: 12px; }
</style></head><body>
  <div class="texto">
    <div class="marca"><div class="logo">A</div>Atrium</div>
    <h1>Vendé tu desarrollo sin que el comprador tenga que ir a verlo.</h1>
    <p>Recorrido 360°, plano interactivo y un asistente con IA que atiende cada consulta.</p>
  </div>
  <div class="foto">
    <div class="ficha">
      <div class="fila"><span class="cod">4B</span><span class="chip">Disponible</span></div>
      <div class="det">2 ambientes, 52 m², 4.º piso</div>
      <div class="precio">USD 98.000</div>
    </div>
  </div>
</body></html>`;

const navegador = await puppeteer.launch({ headless: true });
try {
  const pagina = await navegador.newPage();
  await pagina.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
  await pagina.setContent(html, { waitUntil: 'load' });
  await pagina.evaluate(() => document.fonts.ready);
  const jpg = await pagina.screenshot({ type: 'jpeg', quality: 86 });
  writeFileSync(raiz + 'public/og-atrium.jpg', jpg);
  console.log('public/og-atrium.jpg listo');
} finally {
  await navegador.close();
}

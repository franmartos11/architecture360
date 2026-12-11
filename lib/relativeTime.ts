import { intlLocale, type Locale } from '@/lib/i18n/locales';
// Cada entrada es [factor de conversión a la unidad siguiente, nombre en singular].
const UNITS: [number, string][] = [
  [60, 'segundo'],
  [60, 'minuto'],
  [24, 'hora'],
  [7, 'día'],
];

// "hace 2h", "hace 3d" — al estilo de cualquier feed real, en vez de la
// fecha absoluta cruda. Pasada una semana, cae a fecha corta para no
// mostrar "hace 14d" indefinidamente.
const UNITS_EN = ['second', 'minute', 'hour', 'day'];

// Las fechas se muestran en hora Argentina, también en el servidor (Vercel corre
// en UTC): si no, lo que pinta el servidor y lo que hidrata el navegador no coinciden.
const AR_TZ = 'America/Argentina/Buenos_Aires';
const yearInAr = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: AR_TZ, year: 'numeric' }).format(d);

/**
 * `now` (ms): el "ahora" contra el que se cuenta. Las pantallas armadas en el
 * servidor pasan la hora del servidor para que la hidratación diga lo mismo.
 */
export function formatRelativeTime(iso: string, locale: Locale = 'es', now: number = Date.now()): string {
  const en = locale === 'en';
  const diffMs = now - new Date(iso).getTime();
  let seconds = Math.floor(diffMs / 1000);
  if (seconds < 5) return en ? 'just now' : 'ahora';

  for (const [i, [factor, singular]] of UNITS.entries()) {
    if (seconds < factor) {
      if (en) return `${seconds} ${UNITS_EN[i]}${seconds === 1 ? '' : 's'} ago`;
      return `hace ${seconds} ${seconds === 1 ? singular : `${singular}s`}`;
    }
    seconds = Math.floor(seconds / factor);
  }

  const date = new Date(iso);
  const sameYear = yearInAr(date) === yearInAr(new Date(now));
  return date.toLocaleDateString(intlLocale(locale), { timeZone: AR_TZ, day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' });
}

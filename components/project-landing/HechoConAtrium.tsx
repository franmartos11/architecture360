import Link from 'next/link';

// Marca discreta del pie de los sitios de empresas en prueba (Project.isTrial).
export default function HechoConAtrium({ isTrial, label }: { isTrial?: boolean; label: string }) {
  if (!isTrial) return null;
  return (
    <Link
      href="/"
      className="basis-full text-xs text-[var(--theme-text-muted)] no-underline hover:text-[var(--theme-accent)] transition-colors"
    >
      {label}
    </Link>
  );
}

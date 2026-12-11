import { PageSkeleton, SkeletonCard } from '@/components/ui/Skeleton';

// Esqueleto de Mis proyectos mientras el servidor arma la lista: la misma grilla de tarjetas.
export default function Loading() {
  return (
    <div className="carga-guiada min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE] flex flex-wrap items-stretch">
      <main className="flex-[999_1_640px] min-w-0 px-4 py-8 sm:px-10 sm:py-10">
        <PageSkeleton eyebrow={false} title={false} actions={1}>
          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))' }}>
            {Array.from({ length: 6 }, (_, i) => <SkeletonCard key={i} lines={2} />)}
          </div>
        </PageSkeleton>
      </main>
    </div>
  );
}

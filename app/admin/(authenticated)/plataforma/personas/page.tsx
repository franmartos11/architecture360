import { Suspense } from 'react';
import PersonasSection from '../_components/PersonasSection';

// useSearchParams (filtro de la lista) pide un Suspense.
export default function Page() {
  return (
    <Suspense>
      <PersonasSection />
    </Suspense>
  );
}

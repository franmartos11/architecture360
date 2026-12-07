'use client';

import { use } from 'react';
import TourEditor from '@/components/admin/TourEditor';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import { useUnitShell } from '../unit-shell-context';

export default function AdminUnitTourPage({ params }: { params: Promise<{ id: string; floorId: string; unitId: string }> }) {
  const { id: buildingId, floorId, unitId } = use(params);
  const { values, patch } = useUnitShell();

  return (
    <div className="flex flex-col gap-4">
      <TourEditor
        initialTourData={values.tourData}
        onPersist={next => patch({ tourData: next })}
        unitExtrasOnly
        uploadsHint={
          <p className="m-0 text-sm text-gray-500 leading-relaxed">
            Conectá con flechas las vistas 360° y elegí la escena de inicio.{' '}
            <Link href={`/admin/edificios/${buildingId}/pisos/${floorId}/unidades/${unitId}/ambientes`} className="font-semibold text-gray-900 underline underline-offset-2">
              Las panorámicas se suben en Ambientes, cada una en su ambiente.
            </Link>
          </p>
        }
      />
    </div>
  );
}

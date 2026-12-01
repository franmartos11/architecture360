'use client';

import { useState } from 'react';
import ImageUploader from '@/components/admin/ImageUploader';
import { useToast } from '@/components/ui/ToastProvider';
import { useActiveProjectId, withActiveProject } from '@/lib/active-project-context';

/**
 * Foto de portada para el celular (theme_config.heroMobileImage). Se guarda
 * sola al subirla o quitarla: va aparte del resto del formulario y el
 * servidor la mezcla con el theme_config guardado (ver PATCH
 * /api/admin/project), así no pisa colores, FAQ ni nada más del tema.
 *
 * Con `onChange` en vez de guardar sola: la usa un formulario que la manda
 * junto con lo suyo (PortadaEditor).
 */
export default function PortadaCelularUploader({
  initialValue,
  onChange,
  onSaved,
}: {
  initialValue: string;
  onChange?: (url: string) => void;
  onSaved?: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const toast = useToast();
  const activeProjectId = useActiveProjectId();

  const cambiar = async (url: string) => {
    setValue(url);
    if (onChange) { onChange(url); return; }
    const res = await fetch(withActiveProject('/api/admin/project', activeProjectId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heroMobileImage: url }),
    });
    if (res.ok) { toast(url ? 'Foto para celular guardada.' : 'Foto para celular quitada.'); onSaved?.(); }
    else toast('No se pudo guardar la foto para celular.', 'error');
  };

  return (
    <div className="flex flex-col gap-1">
      <ImageUploader
        label="Foto para celular (opcional)"
        value={value}
        onChange={cambiar}
        folder="masterplan"
        minWidth={1300}
      />
      <p className="text-xs text-gray-500">
        Vertical, de al menos 1300 × 2300 px. En el celular la portada ocupa la pantalla parada:
        sin esta foto, se recorta la de arriba y puede verse estirada.
      </p>
    </div>
  );
}

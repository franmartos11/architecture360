'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';

// Los comentarios traen el cliente de Supabase entero (auth + realtime,
// ~60 KB comprimidos) y consultan la sesión apenas montan. Están al fondo de
// la landing: se cargan recién cuando el visitante se acerca, así no compiten
// con el primer dibujo de la página.
const CommentSection = dynamic(() => import('@/components/CommentSection'), { ssr: false });

export default function CommentSectionLazy(props: { entityType: 'project'; entityId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cerca, setCerca] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || cerca) return;
    // Todos los navegadores actuales lo tienen; sin él (jsdom) no se cargan.
    if (typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setCerca(true); io.disconnect(); }
    }, { rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [cerca]);

  // min-h: reserva lugar mientras carga, para que el footer no salte.
  return <div ref={ref} className="min-h-[160px]">{cerca && <CommentSection {...props} />}</div>;
}

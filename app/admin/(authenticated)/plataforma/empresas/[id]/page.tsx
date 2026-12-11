'use client';

import { useParams } from 'next/navigation';
import EmpresaDetail from '../../_components/EmpresaDetail';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <EmpresaDetail key={id} id={id} />;
}

'use client';

import { createContext, useContext } from 'react';
import type { buildCompanyRows } from '@/lib/platform-companies';
import type { usePlatformData } from '../_lib/use-platform-data';
import type { usePlatformActions } from '../_lib/use-platform-actions';

export type EmpresasCtx = ReturnType<typeof usePlatformData> &
  ReturnType<typeof usePlatformActions> & {
    rows: ReturnType<typeof buildCompanyRows<import('../_lib/types').CompanyRow>>;
  };

const Ctx = createContext<EmpresasCtx | null>(null);
export const EmpresasProvider = Ctx.Provider;

export function useEmpresas(): EmpresasCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useEmpresas fuera de EmpresasShell');
  return v;
}

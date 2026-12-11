import { NextResponse } from 'next/server';

/**
 * Un pedido inválido (400) o algo que no es de la empresa (404) en las funciones
 * de datos que comparten las rutas y las páginas del panel. Lleva el mismo
 * mensaje y estado que la ruta responde; las páginas lo usan para volver a la
 * vista por defecto en vez de mostrar un error.
 */
export class CompanyDataError extends Error {
  readonly status: 400 | 404;
  constructor(message: string, status: 400 | 404) {
    super(message);
    this.name = 'CompanyDataError';
    this.status = status;
  }
}

/** La respuesta de la ruta para un CompanyDataError; null si es otro error. */
export function companyDataErrorResponse(e: unknown): NextResponse | null {
  return e instanceof CompanyDataError ? NextResponse.json({ error: e.message }, { status: e.status }) : null;
}

import { NextResponse } from 'next/server';

// Respuestas comunes de las rutas de "Mi empresa".
export const notCompanyAdmin = () =>
  NextResponse.json({ error: 'Solo un administrador de la empresa puede hacer esto.' }, { status: 403 });

export const LAST_ADMIN_ERROR = 'La empresa tiene que tener al menos un administrador.';

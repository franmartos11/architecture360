import { describe, it, expect } from 'vitest';
import { parseInviteEmails } from './invite-emails';

describe('parseInviteEmails', () => {
  it('separa por comas, punto y coma, espacios y renglones; minúsculas y sin repetir', () => {
    expect(parseInviteEmails('Ana@Mail.com, beto@x.com;ceci@y.com\n dani@z.com  ana@mail.com')).toEqual({
      validos: ['ana@mail.com', 'beto@x.com', 'ceci@y.com', 'dani@z.com'], invalidos: [],
    });
  });

  it('acepta lo que se copia de un mail: "Nombre <mail>"', () => {
    expect(parseInviteEmails('Ana Gómez <ana@mail.com>, "Beto, ventas" <beto@x.com>\nCeci <ceci@y.com>')).toEqual({
      validos: ['ana@mail.com', 'beto@x.com', 'ceci@y.com'], invalidos: [],
    });
  });

  it('marca lo que no es un mail', () => {
    expect(parseInviteEmails('ana@mail.com, beto@, hola')).toEqual({ validos: ['ana@mail.com'], invalidos: ['beto@', 'hola'] });
  });

  it('vacío', () => {
    expect(parseInviteEmails('  \n ,')).toEqual({ validos: [], invalidos: [] });
  });
});

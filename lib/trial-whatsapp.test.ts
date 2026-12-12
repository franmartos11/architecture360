import { describe, it, expect } from 'vitest';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { trialWaLink, getVerifierNumber } from './trial-whatsapp';

describe('trialWaLink', () => {
  it('arma el link de wa.me con el mensaje codificado', () => {
    expect(trialWaLink('5491122334455', '012345')).toBe(
      'https://wa.me/5491122334455?text=Mi%20c%C3%B3digo%20de%20Atrium%20es%20012345'
    );
  });
});

describe('getVerifierNumber', () => {
  it('devuelve el número del bot verificador', async () => {
    const s = mockSupabase({ results: [{ data: { numero: '549111' } }] });
    expect(await getVerifierNumber(s as never)).toBe('549111');
    const chain = s.from.mock.results[0].value;
    expect(s.from).toHaveBeenCalledWith('wa_bots');
    expect(chain.eq).toHaveBeenCalledWith('verifica_pruebas', true);
  });
  it('null sin bot o sin número', async () => {
    expect(await getVerifierNumber(mockSupabase({ results: [{ data: null }] }) as never)).toBeNull();
    expect(await getVerifierNumber(mockSupabase({ results: [{ data: { numero: null } }] }) as never)).toBeNull();
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';

// El componente real trae supabase-js; acá solo importa cuándo se monta.
vi.mock('@/components/CommentSection', () => ({
  default: ({ entityId }: { entityId: string }) => <p>comentarios de {entityId}</p>,
}));

import CommentSectionLazy from './CommentSectionLazy';

let disparar: (visible: boolean) => void = () => {};
beforeEach(() => {
  class IO {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { disparar = v => cb([{ isIntersecting: v }]); }
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  }
  (globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = IO;
});
afterEach(() => cleanup());

describe('CommentSectionLazy', () => {
  it('no monta los comentarios hasta que el visitante se acerca', async () => {
    render(<CommentSectionLazy entityType="project" entityId="p1" />);
    expect(screen.queryByText('comentarios de p1')).toBeNull();

    await act(async () => { disparar(false); });
    expect(screen.queryByText('comentarios de p1')).toBeNull();

    await act(async () => { disparar(true); });
    expect(await screen.findByText('comentarios de p1')).toBeTruthy();
  });
});

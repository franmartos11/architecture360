import { describe, it, expect } from 'vitest';
import { isSocialRoute } from './social-routes';

describe('isSocialRoute', () => {
  it.each([
    '/feed', '/feed/', '/mensajes', '/mensajes/abc', '/guardados', '/etiqueta/obra', '/directorio',
    '/portfolio/ana/seguidores', '/portfolio/ana/siguiendo',
    '/api/posts', '/api/posts/1/like', '/api/post-comments/2', '/api/conversations', '/api/follows/ana',
    '/api/notifications', '/api/blocks/x', '/api/reports', '/api/events/9', '/api/profiles/suggestions',
  ])('corta %s', (path) => {
    expect(isSocialRoute(path)).toBe(true);
  });

  it.each([
    '/', '/portfolio/ana', '/portfolio/ana/', '/admin/portfolio', '/admin/proyectos', '/proyecto/torre',
    '/feedback', '/mensajeria', '/api/postsx', '/api/profiles/search', '/api/comments', '/api/collaborators',
    '/api/members', '/api/transfers', '/api/leads', '/proyecto/torre/feed',
  ])('deja pasar %s', (path) => {
    expect(isSocialRoute(path)).toBe(false);
  });
});

// Profile pictures of other people, so a person's photo can appear wherever they are listed
// (class lists, registers, messages, the sidebar). Each picture is one small JPEG in R2; a person
// changes their own with PUT /me/avatar.
//
// Who can see whose: everyone sees their own, and staff pictures are shown to everybody signed in.
// A student's picture is shown to staff only, never to other students. Anything else answers 404,
// the same as "no picture", so nothing is revealed about who has one.

import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requireSignedIn, signedInUser } from '../lib/session';

export const avatarRoutes = new Hono<AppEnv>();

avatarRoutes.use(requireSignedIn);

avatarRoutes.get('/:id', async (c) => {
  const viewer = signedInUser(c);
  const id = c.req.param('id');
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return c.body(null, 404);

  if (id !== viewer.id && viewer.role === 'student') {
    const target = await c.env.DB.prepare('SELECT role FROM users WHERE id = ?').bind(id).first<{ role: string }>();
    if (!target || target.role === 'student') return c.body(null, 404);
  }

  const key = `avatars/${id}`;
  const head = await c.env.FILES.head(key);
  if (!head) return c.body(null, 404);
  // "no-cache" means the browser may keep it but asks first, so a new picture shows up straight away
  // while an unchanged one costs only a tiny "304 not modified" answer.
  const headers = {
    'Content-Type': 'image/jpeg',
    'Cache-Control': 'private, no-cache',
    ETag: head.httpEtag,
    'X-Content-Type-Options': 'nosniff',
  };
  if (c.req.header('If-None-Match') === head.httpEtag) return c.body(null, 304, headers);
  const photo = await c.env.FILES.get(key);
  if (!photo) return c.body(null, 404);
  return c.body(photo.body, 200, headers);
});

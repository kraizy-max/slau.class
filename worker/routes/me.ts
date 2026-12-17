import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { hashPassword, verifyPassword } from '../lib/crypto';
import { ApiError, nowIso, readJson } from '../lib/http';
import { requireSignedIn, signedInUser } from '../lib/session';
import { getSettings } from '../lib/settings';
import { getUserById } from '../lib/users';
import { PASSWORD_RULE } from './auth';

export const me = new Hono<AppEnv>();

// Open to people still on the default password: they need these two routes to replace it.
me.use(requireSignedIn);

me.get('/', async (c) => {
  return c.json({ user: signedInUser(c), settings: await getSettings(c.env.DB) });
});

// Profile picture: a small JPEG the browser has already resized, one per person, kept in R2.
me.get('/avatar', async (c) => {
  const photo = await c.env.FILES.get(`avatars/${signedInUser(c).id}`);
  if (!photo) return c.body(null, 404);
  return c.body(photo.body, 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
});

me.put('/avatar', async (c) => {
  const { image } = await readJson(
    c,
    z.object({ image: z.string().max(300_000, 'That picture is too large.').regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/, 'Choose a picture.') })
  );
  const bytes = Uint8Array.from(atob(image.slice(image.indexOf(',') + 1)), (ch) => ch.charCodeAt(0));
  await c.env.FILES.put(`avatars/${signedInUser(c).id}`, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
  return c.json({ ok: true });
});

/** Change your own password. Users who only use Google may set one without a current password. */
me.post('/password', async (c) => {
  const body = await readJson(
    c,
    z.object({ currentPassword: z.string().max(128).optional(), newPassword: PASSWORD_RULE })
  );
  const user = await getUserById(c.env.DB, signedInUser(c).id);
  if (!user) throw new ApiError(401, 'Please sign in.', 'unauthenticated');

  if (user.password_hash) {
    const ok = body.currentPassword ? await verifyPassword(body.currentPassword, user.password_hash) : false;
    if (!ok) throw new ApiError(400, 'Your current password is not correct.', 'bad_current_password');
  }
  if (body.newPassword === c.env.DEFAULT_PASSWORD || body.newPassword === body.currentPassword) {
    throw new ApiError(400, 'Choose a password different from your current one and from the default password.', 'weak_password');
  }

  // Keep this session, end all others.
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?').bind(
      await hashPassword(body.newPassword),
      nowIso(),
      user.id
    ),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(user.id, c.get('sessionId') ?? ''),
  ]);
  return c.json({ ok: true });
});

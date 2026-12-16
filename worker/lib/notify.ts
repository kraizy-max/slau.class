// In-portal notifications (stored, then pushed live) and email.

import type { Context } from 'hono';
import type { LiveEvent, NotificationType, NotificationView } from '../../shared/types';
import type { AppEnv } from '../env';
import { hubFor } from '../live';
import { nowIso } from './http';
import { getSettings } from './settings';

export interface NewNotification {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  linkTab?: string;
}

/** Runs work after the response is sent, without failing the request if it throws. */
function background(c: Context<AppEnv>, work: Promise<unknown>) {
  const safe = work.catch((err) => console.error('Background task failed', err));
  try {
    c.executionCtx.waitUntil(safe);
  } catch {
    // No execution context (some test setups): the promise still runs.
  }
}

/** Pushes an event to everyone listed who has the portal open. */
export function pushLive(c: Context<AppEnv>, userIds: string[], event: LiveEvent) {
  background(
    c,
    Promise.all([...new Set(userIds)].map((id) => hubFor(c.env, id).push(event)))
  );
}

/** Stores notifications and pushes each one live to its recipient. */
export async function notify(c: Context<AppEnv>, items: NewNotification[]): Promise<void> {
  if (!items.length) return;
  const now = nowIso();
  const rows: NotificationView[] = items.map((n) => ({
    id: crypto.randomUUID(),
    type: n.type,
    title: n.title.slice(0, 160),
    body: n.body.slice(0, 600),
    linkTab: n.linkTab ?? null,
    createdAt: now,
    read: false,
  }));
  const db = c.env.DB;
  // D1 batches are limited in size, so insert in chunks.
  for (let i = 0; i < rows.length; i += 50) {
    await db.batch(
      rows.slice(i, i + 50).map((r, j) =>
        db
          .prepare('INSERT INTO notifications (id, user_id, type, title, body, link_tab, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(r.id, items[i + j].userId, r.type, r.title, r.body, r.linkTab, r.createdAt)
      )
    );
  }
  background(
    c,
    Promise.all(rows.map((r, i) => hubFor(c.env, items[i].userId).push({ kind: 'notification', notification: r })))
  );
}

/**
 * Sends a plain-text email through Cloudflare Email Service, after the response.
 * Skipped (not an error) when EMAIL_FROM is not configured or there is no address.
 */
export function sendEmail(c: Context<AppEnv>, to: string | null, subject: string, text: string): 'queued' | 'skipped' {
  if (!to || !c.env.EMAIL_FROM) return 'skipped';
  background(
    c,
    (async () => {
      const settings = await getSettings(c.env.DB);
      await c.env.EMAIL.send({
        from: { name: settings.brandName, email: c.env.EMAIL_FROM },
        to,
        subject,
        text: `${text}\n\n—\n${settings.brandName}\nThis message was sent automatically. Please do not reply.`,
      });
    })()
  );
  return 'queued';
}

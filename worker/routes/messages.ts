// Direct messages and the notification bell.
//
// Who can start a conversation (checked on the server):
// - students: administrators, the bursar and the lecturers of units they are registered for;
// - lecturers: administrators, the bursar, other lecturers, and students in their units;
// - administrators and the bursar: anyone.
// Anyone may reply to a message they received.

import { Hono } from 'hono';
import { z } from 'zod';
import type { Contact, Conversation, MessageView, NotificationView, Role, SessionUser } from '../../shared/types';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { notify, pushLive } from '../lib/notify';
import { requireRole, signedInUser } from '../lib/session';
import { roleSql } from '../lib/users';

export const messageRoutes = new Hono<AppEnv>();

interface ContactRow {
  id: string;
  display_name: string;
  role: Role;
  reg_number: string | null;
  detail: string | null;
}

function toContact(r: ContactRow): Contact {
  const detail =
    r.role === 'student'
      ? (r.reg_number ?? 'Student')
      : r.role === 'admin'
        ? 'Administrator'
        : r.role === 'bursar'
          ? 'Bursar'
          : `Lecturer${r.detail ? ` · ${r.detail}` : ''}`;
  return { id: r.id, displayName: r.display_name, role: r.role, detail };
}

const LECTURER_UNITS = `(SELECT group_concat(code, ', ') FROM course_units WHERE lecturer_id = u.id)`;

async function contactsFor(db: D1Database, viewer: SessionUser): Promise<Contact[]> {
  let sql: string;
  let args: unknown[];
  if (viewer.role === 'admin' || viewer.role === 'bursar') {
    sql = `SELECT u.id, u.display_name, ${roleSql()} AS role, u.reg_number, ${LECTURER_UNITS} AS detail FROM users u
           WHERE u.status != 'disabled' AND u.id != ?`;
    args = [viewer.id];
  } else if (viewer.role === 'lecturer') {
    sql = `SELECT u.id, u.display_name, ${roleSql()} AS role, u.reg_number, ${LECTURER_UNITS} AS detail FROM users u
           WHERE u.status != 'disabled' AND u.id != ? AND (
             u.role IN ('admin', 'lecturer') OR u.id IN (
               SELECT e.student_id FROM enrollments e JOIN course_units cu ON cu.id = e.course_unit_id
               WHERE cu.lecturer_id = ? AND e.status = 'enrolled'))`;
    args = [viewer.id, viewer.id];
  } else {
    sql = `SELECT u.id, u.display_name, ${roleSql()} AS role, u.reg_number,
             (SELECT group_concat(cu.code, ', ') FROM course_units cu JOIN enrollments e ON e.course_unit_id = cu.id
              WHERE cu.lecturer_id = u.id AND e.student_id = ? AND e.status = 'enrolled') AS detail
           FROM users u
           WHERE u.status != 'disabled' AND (
             u.role = 'admin' OR u.id IN (
               SELECT cu.lecturer_id FROM course_units cu JOIN enrollments e ON e.course_unit_id = cu.id
               WHERE e.student_id = ? AND e.status = 'enrolled'))`;
    args = [viewer.id, viewer.id];
  }
  const { results } = await db.prepare(`${sql} ORDER BY role, u.display_name LIMIT 2000`).bind(...args).all<ContactRow>();
  return results.map(toContact);
}

async function mayMessage(db: D1Database, viewer: SessionUser, recipientId: string): Promise<boolean> {
  if (recipientId === viewer.id) return false;
  const received = await db.prepare('SELECT 1 FROM messages WHERE sender_id = ? AND recipient_id = ? LIMIT 1').bind(recipientId, viewer.id).first();
  if (received) return true;
  return (await contactsFor(db, viewer)).some((c) => c.id === recipientId);
}

function toMessage(r: { id: string; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null }): MessageView {
  return { id: r.id, senderId: r.sender_id, recipientId: r.recipient_id, body: r.body, createdAt: r.created_at, readAt: r.read_at };
}

// ------------------------------------------------------------------ messages

messageRoutes.get('/messages/contacts', requireRole(), async (c) => c.json({ contacts: await contactsFor(c.env.DB, signedInUser(c)) }));

messageRoutes.get('/messages/conversations', requireRole(), async (c) => {
  const viewer = signedInUser(c);
  const { results } = await c.env.DB.prepare(
    `WITH mine AS (
       SELECT m.*, CASE WHEN m.sender_id = ?1 THEN m.recipient_id ELSE m.sender_id END AS other_id
       FROM messages m WHERE m.sender_id = ?1 OR m.recipient_id = ?1
     ), latest AS (
       SELECT other_id, MAX(created_at) AS last_at,
              SUM(CASE WHEN recipient_id = ?1 AND read_at IS NULL THEN 1 ELSE 0 END) AS unread
       FROM mine GROUP BY other_id
     )
     SELECT u.id, u.display_name, ${roleSql()} AS role, u.reg_number, ${LECTURER_UNITS} AS detail, l.unread,
            m.id AS m_id, m.sender_id, m.recipient_id, m.body, m.created_at, m.read_at
     FROM latest l
     JOIN users u ON u.id = l.other_id
     JOIN mine m ON m.other_id = l.other_id AND m.created_at = l.last_at
     ORDER BY l.last_at DESC LIMIT 200`
  )
    .bind(viewer.id)
    .all<ContactRow & { unread: number; m_id: string; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null }>();
  const seen = new Set<string>();
  const conversations: Conversation[] = [];
  for (const r of results) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    conversations.push({
      contact: toContact(r),
      unread: r.unread,
      lastMessage: toMessage({ id: r.m_id, sender_id: r.sender_id, recipient_id: r.recipient_id, body: r.body, created_at: r.created_at, read_at: r.read_at }),
    });
  }
  return c.json({ conversations });
});

messageRoutes.get('/messages/with/:userId', requireRole(), async (c) => {
  const viewer = signedInUser(c);
  const other = c.req.param('userId');
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
     ORDER BY created_at DESC LIMIT 200`
  )
    .bind(viewer.id, other, other, viewer.id)
    .all<{ id: string; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null }>();
  // Opening the conversation marks what they sent you as read.
  await c.env.DB.prepare('UPDATE messages SET read_at = ? WHERE sender_id = ? AND recipient_id = ? AND read_at IS NULL')
    .bind(nowIso(), other, viewer.id)
    .run();
  return c.json({ messages: results.reverse().map(toMessage) });
});

messageRoutes.post('/messages', requireRole(), async (c) => {
  const viewer = signedInUser(c);
  const body = await readJson(
    c,
    z.object({
      recipientId: z.string().min(1).max(64),
      body: z.string().trim().min(1, 'Write a message first.').max(4000),
    })
  );
  if (!(await mayMessage(c.env.DB, viewer, body.recipientId))) {
    throw new ApiError(403, 'You cannot message this person.', 'forbidden');
  }
  const message: MessageView = {
    id: crypto.randomUUID(),
    senderId: viewer.id,
    recipientId: body.recipientId,
    body: body.body,
    createdAt: nowIso(),
    readAt: null,
  };
  await c.env.DB.prepare('INSERT INTO messages (id, sender_id, recipient_id, body, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(message.id, message.senderId, message.recipientId, message.body, message.createdAt)
    .run();
  // Live: the recipient's open chats, and the sender's other tabs.
  pushLive(c, [message.recipientId, viewer.id], { kind: 'message', message, senderName: viewer.displayName });
  await notify(c, [
    {
      userId: message.recipientId,
      type: 'message',
      title: `Message from ${viewer.displayName}`,
      body: message.body.length > 140 ? `${message.body.slice(0, 137)}…` : message.body,
      linkTab: 'messages',
    },
  ]);
  return c.json({ message }, 201);
});

// ------------------------------------------------------------------ notification bell

messageRoutes.get('/notifications', requireRole(), async (c) => {
  const viewer = signedInUser(c);
  const [{ results }, unread] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .bind(viewer.id)
      .all<{ id: string; type: NotificationView['type']; title: string; body: string; link_tab: string | null; created_at: string; read_at: string | null }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').bind(viewer.id).first<{ n: number }>(),
  ]);
  const notifications: NotificationView[] = results.map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    linkTab: n.link_tab,
    createdAt: n.created_at,
    read: Boolean(n.read_at),
  }));
  return c.json({ notifications, unread: unread?.n ?? 0 });
});

messageRoutes.post('/notifications/read', requireRole(), async (c) => {
  const viewer = signedInUser(c);
  const body = await readJson(c, z.object({ ids: z.array(z.string().max(64)).max(200).optional(), all: z.boolean().optional() }));
  const now = nowIso();
  if (body.all) {
    await c.env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').bind(now, viewer.id).run();
  } else if (body.ids?.length) {
    await c.env.DB.batch(
      body.ids.map((id) => c.env.DB.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL').bind(now, id, viewer.id))
    );
  }
  return c.json({ ok: true });
});


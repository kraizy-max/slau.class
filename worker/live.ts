// Real-time updates. Each signed-in person has one LiveHub Durable Object
// (named by their user id) that holds their open WebSocket connections: one
// per browser tab or installed app. The API calls push() on it when there is
// a new notification or message, and every connection receives it at once.
//
// The hub uses the WebSocket Hibernation API, so idle connections cost nothing
// while waiting, and answers "ping" with "pong" without waking up.

import { DurableObject } from 'cloudflare:workers';
import type { LiveEvent } from '../shared/types';
import { sha256Hex } from './lib/crypto';
import { SESSION_COOKIE } from './lib/session';

export class LiveHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Sends an event to every open connection for this person. */
  async push(event: LiveEvent): Promise<number> {
    const text = JSON.stringify(event);
    let delivered = 0;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(text);
        delivered++;
      } catch {
        // A connection that is closing; the runtime cleans it up.
      }
    }
    return delivered;
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    ws.close(code === 1005 ? 1000 : code, 'closing');
  }
}

function readCookie(header: string | null, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

/**
 * GET /api/live: upgrades to a WebSocket for the signed-in person.
 * Handled before the Hono app because a 101 response must be returned as-is.
 */
export async function handleLive(request: Request, env: Env): Promise<Response> {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return new Response('Expected a WebSocket upgrade.', { status: 426 });
  }
  // Refuse connections opened by other sites (cross-site WebSocket hijacking).
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return new Response('Forbidden', { status: 403 });
  }
  const token = readCookie(request.headers.get('cookie'), SESSION_COOKIE);
  if (!token || token.length > 100) return new Response('Please sign in.', { status: 401 });
  const session = await env.DB.prepare(
    `SELECT s.user_id FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ? AND u.status != 'disabled'`
  )
    .bind(await sha256Hex(token), new Date().toISOString())
    .first<{ user_id: string }>();
  if (!session) return new Response('Please sign in.', { status: 401 });

  const hub = env.LIVE.get(env.LIVE.idFromName(session.user_id));
  return hub.fetch(request);
}

export function hubFor(env: Env, userId: string) {
  return env.LIVE.get(env.LIVE.idFromName(userId));
}

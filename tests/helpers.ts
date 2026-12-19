import { env, exports } from 'cloudflare:workers';
import { hashPassword } from '../worker/lib/crypto';

export const ORIGIN = 'http://portal.test';

/** A tiny cookie-keeping client for the Worker under test. */
export class Client {
  cookies = new Map<string, string>();

  async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const init: RequestInit = { method, headers: { ...headers }, redirect: 'manual' };
    const h = init.headers as Record<string, string>;
    if (this.cookies.size) h.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body instanceof Uint8Array || body instanceof ArrayBuffer) {
      h['content-type'] ??= 'application/octet-stream';
      init.body = body;
    } else if (body !== undefined) {
      h['content-type'] ??= 'application/json';
      init.body = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const res = await exports.default.fetch(new Request(`${ORIGIN}${path}`, init));
    for (const raw of res.headers.getSetCookie()) {
      const [pair, ...attrs] = raw.split(';');
      const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
      const expired = attrs.some((a: string) => /max-age=0/i.test(a)) || value === '';
      if (expired) this.cookies.delete(name.trim());
      else this.cookies.set(name.trim(), value);
    }
    return res;
  }

  get(path: string) {
    return this.request('GET', path);
  }
  post(path: string, body?: unknown) {
    return this.request('POST', path, body ?? {});
  }
  patch(path: string, body: unknown) {
    return this.request('PATCH', path, body);
  }
  put(path: string, body: unknown) {
    return this.request('PUT', path, body);
  }
}

let counter = 0;

export async function makeUser(opts: {
  role: 'student' | 'lecturer' | 'admin' | 'bursar';
  password?: string;
  email?: string;
  regNumber?: string;
  name?: string;
  status?: 'invited' | 'active' | 'disabled';
}) {
  counter += 1;
  const id = crypto.randomUUID();
  const email = opts.email ?? (opts.role === 'student' ? null : `${opts.role}${counter}@slau.ac.ug`);
  // A bursar is stored as an administrator account limited to fees.
  const storedRole = opts.role === 'bursar' ? 'admin' : opts.role;
  const adminScope = opts.role === 'bursar' ? 'bursar' : null;
  const reg = opts.regNumber ?? (opts.role === 'student' ? `BAIT/2025/${String(counter).padStart(3, '0')}` : null);
  await env.DB.prepare(
    `INSERT INTO users (id, email, reg_number, display_name, role, admin_scope, status, programme_code, password_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      email,
      reg,
      opts.name ?? `Test ${opts.role} ${counter}`,
      storedRole,
      adminScope,
      opts.status ?? 'active',
      reg ? reg.split('/')[0] : null,
      opts.password ? await hashPassword(opts.password) : null
    )
    .run();
  return { id, email, regNumber: reg };
}

export async function signedIn(role: 'student' | 'lecturer' | 'admin' | 'bursar') {
  const user = await makeUser({ role, password: 'correct-horse' });
  const client = new Client();
  const res = await client.post('/api/auth/login', {
    identifier: user.email ?? user.regNumber,
    password: 'correct-horse',
  });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${await res.text()}`);
  return { client, user };
}

let unitAdmin: Promise<Client> | null = null;

/** An administrator creates a BAIT unit in the active semester and assigns it to `lecturerId`. */
export async function createUnitFor(lecturerId: string, overrides: Record<string, unknown> = {}) {
  unitAdmin ??= signedIn('admin').then((s) => s.client);
  const admin = await unitAdmin;
  const semesterId = (await env.DB.prepare('SELECT id FROM semesters WHERE is_active = 1').first<{ id: string }>())!.id;
  const res = await admin.post('/api/course-units', {
    code: `BAIT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    title: 'Data Structures',
    programmeCode: 'BAIT',
    semesterId,
    credits: 3,
    scheduleDay: 'Monday',
    startTime: '09:00',
    endTime: '12:00',
    room: 'Lab 1',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    lecturerId,
    ...overrides,
  });
  if (res.status !== 201) throw new Error(`create unit failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { unit: import('../shared/types').CourseUnit }).unit;
}

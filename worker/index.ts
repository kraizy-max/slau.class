import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { PublicConfig } from '../shared/types';
import type { AppEnv } from './env';
import { ApiError } from './lib/http';
import { handleLive } from './live';
import { loadSession, requireRole } from './lib/session';
import { getSettings } from './lib/settings';
import { admin } from './routes/admin';
import { assessmentRoutes } from './routes/assessments';
import { attendanceRoutes } from './routes/attendance';
import { auth } from './routes/auth';
import { calendarRoutes } from './routes/calendar';
import { hodRoutes } from './routes/hod';
import { demoRoutes } from './routes/demo';
import { materialRoutes } from './routes/materials';
import { messageRoutes } from './routes/messages';
import { courses, enrollments } from './routes/courses';
import { me } from './routes/me';
import { avatarRoutes } from './routes/avatars';
import { finance, payments } from './routes/payments';
import { semesters } from './routes/semesters';

const app = new Hono<AppEnv>().basePath('/api');

app.use(secureHeaders());
app.use(async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});

// Cross-site request protection. State-changing requests must be JSON (which a
// form on another site cannot send without a CORS preflight) and, when the
// browser says where they came from, must come from this site.
app.use(async (c, next) => {
  const method = c.req.method;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const origin = c.req.header('origin');
    if (origin && origin !== new URL(c.req.url).origin) {
      throw new ApiError(403, 'Request blocked: it did not come from this site.', 'bad_origin');
    }
    const type = c.req.header('content-type') ?? '';
    const hasBody = (c.req.header('content-length') ?? '0') !== '0' || c.req.header('transfer-encoding');
    // File uploads send raw bytes; every other state-changing request must be JSON.
    const path = new URL(c.req.url).pathname;
    const isFileUpload = method === 'PUT' && (/^\/api\/materials\/[^/]+\/file$/.test(path) || /^\/api\/assessments\/[^/]+\/answer-file$/.test(path));
    if (hasBody && !isFileUpload && !type.startsWith('application/json')) {
      throw new ApiError(415, 'Send JSON.', 'unsupported_media_type');
    }
  }
  await next();
});

app.use(loadSession);

app.get('/health', (c) => c.json({ ok: true }));

app.get('/public/config', async (c) => {
  const settings = await getSettings(c.env.DB);
  const config: PublicConfig = {
    brandName: settings.brandName,
    activeSemester: settings.activeSemester,
    googleSignInEnabled: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
  };
  return c.json(config);
});

app.get('/programmes', requireRole(), async (c) => {
  const { results } = await c.env.DB.prepare('SELECT code, name, faculty FROM programmes ORDER BY faculty, code').all();
  return c.json({ programmes: results });
});

app.route('/auth', auth);
app.route('/me', me);
app.route('/avatars', avatarRoutes);
app.route('/admin', admin);
app.route('/finance', finance);
app.route('/admin', demoRoutes);
app.route('/payments', payments);
app.route('/semesters', semesters);
app.route('/course-units', courses);
app.route('/enrollments', enrollments);
app.route('/', attendanceRoutes);
app.route('/', assessmentRoutes);
app.route('/', materialRoutes);
app.route('/', messageRoutes);
app.route('/', calendarRoutes);
app.route('/', hodRoutes);

app.notFound((c) => c.json({ error: 'Not found.' }, 404));

app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json({ error: err.message, code: err.code }, err.status);
  }
  console.error('Unhandled API error', err);
  return c.json({ error: 'Something went wrong on our side. Please try again.' }, 500);
});

export { LiveHub } from './live';

export default {
  fetch(request, env, ctx) {
    // WebSocket upgrades go straight to the person's LiveHub (see live.ts).
    if (new URL(request.url).pathname === '/api/live') return handleLive(request, env);
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;

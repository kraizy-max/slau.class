import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { CalendarItem, Contact, LiveEvent, MaterialView, NotificationView } from '../shared/types';
import { Client, createUnitFor, ORIGIN, signedIn } from './helpers';

let counter = 0;

async function classroom() {
  counter += 1;
  const { client: lecturer, user: lecturerUser } = await signedIn('lecturer');
  const unit = await createUnitFor(lecturerUser.id, { code: `BAIT${6000 + counter}`, title: 'Networks', scheduleDay: 'Wednesday', startTime: '14:00', endTime: '17:00', room: 'Lab 2', meetUrl: '' });
  const { client: student, user: studentUser } = await signedIn('student');
  await student.post('/api/enrollments', { courseUnitIds: [unit.id] });
  return { lecturer, lecturerUser, student, studentUser, unit };
}

async function sha256(data: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fakePdf(bytes: number): Uint8Array {
  const data = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i += 65536) crypto.getRandomValues(data.subarray(i, Math.min(bytes, i + 65536)));
  data.set(new TextEncoder().encode('%PDF-1.7\n'), 0);
  return data;
}

describe('issue 8: documents on R2', () => {
  it('a 15 MB PDF uploads, shows for the registered student, and downloads intact', async () => {
    const { lecturer, student, unit } = await classroom();
    const pdf = fakePdf(15 * 1024 * 1024);
    const created = await lecturer.post(`/api/course-units/${unit.id}/materials`, {
      title: 'Week 3 lecture notes',
      category: 'lecture_notes',
      file: { name: 'Week 3 notes.pdf', size: pdf.byteLength },
    });
    expect(created.status).toBe(201);
    const { id, uploadUrl } = (await created.json()) as { id: string; uploadUrl: string };
    const upload = await lecturer.request('PUT', uploadUrl, pdf);
    expect(upload.status).toBe(200);

    const list = (await (await student.get(`/api/materials?courseUnitId=${unit.id}`)).json()) as { materials: MaterialView[] };
    expect(list.materials.map((m) => m.id)).toContain(id);

    const download = await student.get(`/api/materials/${id}/download`);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/pdf');
    expect(await sha256(await download.arrayBuffer())).toBe(await sha256(pdf));
  });

  it('refuses files over the limit, with the real limit in the message', async () => {
    const { lecturer, unit } = await classroom();
    const res = await lecturer.post(`/api/course-units/${unit.id}/materials`, {
      title: 'Huge', category: 'reading', file: { name: 'huge.pdf', size: 21 * 1024 * 1024 },
    });
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: string }).error).toContain('20 MB');

    // A client that lies about the size is still stopped when the bytes arrive.
    const small = await lecturer.post(`/api/course-units/${unit.id}/materials`, {
      title: 'Liar', category: 'reading', file: { name: 'liar.pdf', size: 10 },
    });
    const { uploadUrl } = (await small.json()) as { uploadUrl: string };
    expect((await lecturer.request('PUT', uploadUrl, fakePdf(21 * 1024 * 1024))).status).toBe(413);
  });

  it('refuses web pages and programs, and only staff of the unit can upload', async () => {
    const { lecturer, student, unit } = await classroom();
    for (const name of ['page.html', 'tool.exe', 'script.js']) {
      const res = await lecturer.post(`/api/course-units/${unit.id}/materials`, { title: name, category: 'reading', file: { name, size: 100 } });
      expect(res.status, name).toBe(415);
    }
    expect((await student.post(`/api/course-units/${unit.id}/materials`, { title: 'x', category: 'reading', linkUrl: 'https://example.com' })).status).toBe(403);
    const { client: otherLecturer } = await signedIn('lecturer');
    expect((await otherLecturer.post(`/api/course-units/${unit.id}/materials`, { title: 'x', category: 'reading', linkUrl: 'https://example.com' })).status).toBe(403);
  });

  it('students not registered for the unit cannot download its files', async () => {
    const { lecturer, unit } = await classroom();
    const created = await lecturer.post(`/api/course-units/${unit.id}/materials`, { title: 'Notes', category: 'slides', file: { name: 'n.pdf', size: 1000 } });
    const { id, uploadUrl } = (await created.json()) as { id: string; uploadUrl: string };
    await lecturer.request('PUT', uploadUrl, fakePdf(1000));
    const { client: outsider } = await signedIn('student');
    expect((await outsider.get(`/api/materials/${id}/download`)).status).toBe(404);
    expect((await new Client().get(`/api/materials/${id}/download`)).status).toBe(401);
  });

  it('an upload from another site is blocked', async () => {
    const { lecturer, unit } = await classroom();
    const created = await lecturer.post(`/api/course-units/${unit.id}/materials`, { title: 'Notes', category: 'slides', file: { name: 'n.pdf', size: 10 } });
    const { uploadUrl } = (await created.json()) as { uploadUrl: string };
    const res = await lecturer.request('PUT', uploadUrl, fakePdf(10), { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
  });
});

describe('messages', () => {
  it('students can message their lecturers and admins, not other students or unrelated lecturers', async () => {
    const { lecturerUser, student, lecturer, studentUser } = await classroom();
    const contacts = (await (await student.get('/api/messages/contacts')).json()) as { contacts: Contact[] };
    expect(contacts.contacts.map((c) => c.id)).toContain(lecturerUser.id);
    expect(contacts.contacts.every((c) => c.role !== 'student')).toBe(true);

    const { user: otherStudent } = await signedIn('student');
    const { user: otherLecturer } = await signedIn('lecturer');
    expect((await student.post('/api/messages', { recipientId: otherStudent.id, body: 'hi' })).status).toBe(403);
    expect((await student.post('/api/messages', { recipientId: otherLecturer.id, body: 'hi' })).status).toBe(403);

    expect((await student.post('/api/messages', { recipientId: lecturerUser.id, body: 'When is the test?' })).status).toBe(201);
    const convs = (await (await lecturer.get('/api/messages/conversations')).json()) as { conversations: Array<{ contact: Contact; unread: number }> };
    expect(convs.conversations.find((c) => c.contact.id === studentUser.id)!.unread).toBe(1);
    const thread = (await (await lecturer.get(`/api/messages/with/${studentUser.id}`)).json()) as { messages: Array<{ body: string }> };
    expect(thread.messages.map((m) => m.body)).toEqual(['When is the test?']);
    const after = (await (await lecturer.get('/api/messages/conversations')).json()) as { conversations: Array<{ contact: Contact; unread: number }> };
    expect(after.conversations.find((c) => c.contact.id === studentUser.id)!.unread).toBe(0);
    expect((await lecturer.post('/api/messages', { recipientId: studentUser.id, body: 'Friday.' })).status).toBe(201);
  });
});

describe('notifications', () => {
  it('a verified payment appears in the student’s bell and can be marked read', async () => {
    const { client: admin } = await signedIn('admin');
    const { client: student, user } = await signedIn('student');
    await student.post('/api/payments', { amount: 100_000, method: 'mobile_money', reference: `N-${Date.now()}`, paidOn: '2026-12-01' });
    const pending = (await (await admin.get('/api/finance/payments?status=pending')).json()) as { payments: Array<{ id: string; studentId: string }> };
    await admin.post(`/api/finance/payments/${pending.payments.find((p) => p.studentId === user.id)!.id}/approve`);

    const bell = (await (await student.get('/api/notifications')).json()) as { notifications: NotificationView[]; unread: number };
    expect(bell.unread).toBe(1);
    expect(bell.notifications[0]).toMatchObject({ type: 'payment', title: 'Payment verified', linkTab: 'payments' });
    await student.post('/api/notifications/read', { all: true });
    expect(((await (await student.get('/api/notifications')).json()) as { unread: number }).unread).toBe(0);
  });

  it('pushes new notifications over the live WebSocket', async () => {
    const { lecturer, lecturerUser, student } = await classroom();
    const cookie = [...lecturer.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await exports.default.fetch(
      new Request(`${ORIGIN}/api/live`, { headers: { upgrade: 'websocket', cookie, origin: ORIGIN } })
    );
    expect(res.status).toBe(101);
    const ws = res.webSocket!;
    ws.accept();
    const received = new Promise<LiveEvent>((resolve) => ws.addEventListener('message', (e) => resolve(JSON.parse(e.data as string))));
    await student.post('/api/messages', { recipientId: lecturerUser.id, body: 'Live hello' });
    const event = await received;
    expect(event.kind).toBe('message');
    ws.close();

    const anonymous = await exports.default.fetch(new Request(`${ORIGIN}/api/live`, { headers: { upgrade: 'websocket' } }));
    expect(anonymous.status).toBe(401);
    const crossSite = await exports.default.fetch(
      new Request(`${ORIGIN}/api/live`, { headers: { upgrade: 'websocket', cookie, origin: 'https://evil.example' } })
    );
    expect(crossSite.status).toBe(403);
  });
});

describe('calendar', () => {
  it('shows the student’s classes and lets only admins add campus-wide events', async () => {
    const { student, lecturer, unit } = await classroom();
    const res = await student.get('/api/calendar?from=2026-12-14&to=2026-12-20');
    const { items } = (await res.json()) as { items: CalendarItem[] };
    expect(items.some((i) => i.kind === 'class' && i.startDate === '2026-12-16' && i.unitCode === unit.code)).toBe(true);

    expect((await lecturer.post('/api/events', { title: 'Open day', category: 'campus_life', startDate: '2026-12-18' })).status).toBe(403);
    expect((await lecturer.post('/api/events', { title: 'Revision clinic', category: 'academic', startDate: '2026-12-18', courseUnitId: unit.id })).status).toBe(201);
    const { client: admin } = await signedIn('admin');
    expect((await admin.post('/api/events', { title: 'Graduation', category: 'academic', startDate: '2026-12-19' })).status).toBe(201);

    const again = (await (await student.get('/api/calendar?from=2026-12-14&to=2026-12-20')).json()) as { items: CalendarItem[] };
    expect(again.items.map((i) => i.title)).toEqual(expect.arrayContaining(['Revision clinic', 'Graduation']));
  });
});

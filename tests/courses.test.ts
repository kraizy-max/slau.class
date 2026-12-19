import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { lectureStatus } from '../shared/schedule';
import type { AdminUserRow, CourseUnit, Semester } from '../shared/types';
import { Client, createUnitFor, makeUser, signedIn } from './helpers';

async function activeSemesterId(): Promise<string> {
  const row = await env.DB.prepare('SELECT id FROM semesters WHERE is_active = 1').first<{ id: string }>();
  return row!.id;
}

let unitCounter = 0;
function unitBody(overrides: Record<string, unknown> = {}) {
  unitCounter += 1;
  return {
    code: `BAIT${1100 + unitCounter}`,
    title: 'Software Engineering',
    programmeCode: 'BAIT',
    credits: 4,
    scheduleDay: 'Monday',
    startTime: '09:00',
    endTime: '12:00',
    room: 'Lab 3',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    ...overrides,
  };
}

async function myUnits(client: Client): Promise<CourseUnit[]> {
  return ((await (await client.get('/api/course-units')).json()) as { units: CourseUnit[] }).units;
}

describe('only administrators manage course units', () => {
  it('lecturers cannot add, edit, reassign or delete units, even their own (issue 7)', async () => {
    const { client: lecturer, user } = await signedIn('lecturer');
    const semesterId = await activeSemesterId();
    expect((await lecturer.post('/api/course-units', { semesterId, lecturerId: user.id, ...unitBody() })).status).toBe(403);
    expect((await lecturer.post('/api/course-units', { semesterId, lecturerId: user.id, ...unitBody({ programmeCode: 'BSPH', code: 'BSPH1101' }) })).status).toBe(403);

    const unit = await createUnitFor(user.id);
    expect((await lecturer.patch(`/api/course-units/${unit.id}`, { semesterId, lecturerId: user.id, ...unitBody({ title: 'Renamed' }) })).status).toBe(403);
    expect((await lecturer.put(`/api/course-units/${unit.id}/lecturer`, { lecturerId: user.id })).status).toBe(403);
    expect((await lecturer.request('DELETE', `/api/course-units/${unit.id}`)).status).toBe(403);
    expect((await lecturer.get('/api/course-units/form-options')).status).toBe(403);

    const mine = (await myUnits(lecturer)).find((u) => u.id === unit.id)!;
    expect(mine.title).toBe('Data Structures');
    expect(mine.canEdit).toBe(false);
    expect(mine.canEditMeetLink).toBe(true);
  });

  it('students cannot create units', async () => {
    const { client } = await signedIn('student');
    expect((await client.post('/api/course-units', { semesterId: await activeSemesterId(), ...unitBody() })).status).toBe(403);
  });

  it('admins create units, must pick a real lecturer, and can edit every field', async () => {
    const { client: admin } = await signedIn('admin');
    const lecturer = await makeUser({ role: 'lecturer' });
    const student = await makeUser({ role: 'student' });
    const base = { semesterId: await activeSemesterId(), ...unitBody({ programmeCode: 'BSPH', code: 'BSPH2001' }) };
    expect((await admin.post('/api/course-units', base)).status).toBe(400);
    expect((await admin.post('/api/course-units', { ...base, lecturerId: student.id })).status).toBe(400);
    const created = await admin.post('/api/course-units', { ...base, lecturerId: lecturer.id });
    expect(created.status).toBe(201);
    const unit = ((await created.json()) as { unit: CourseUnit }).unit;
    const edited = await admin.patch(`/api/course-units/${unit.id}`, { ...base, lecturerId: lecturer.id, title: 'Epidemiology' });
    expect(((await edited.json()) as { unit: CourseUnit }).unit.title).toBe('Epidemiology');
  });

  it('admins assign units to lecturers, and one lecturer can teach many units', async () => {
    const { client: admin } = await signedIn('admin');
    const first = await makeUser({ role: 'lecturer' });
    const second = await makeUser({ role: 'lecturer' });
    const units = await Promise.all([1, 2, 3].map(() => createUnitFor(first.id)));

    // Move all three to the second lecturer: they now teach three units.
    for (const u of units) {
      expect((await admin.put(`/api/course-units/${u.id}/lecturer`, { lecturerId: second.id })).status).toBe(200);
    }
    const people = (await (await admin.get('/api/admin/users?role=lecturer')).json()) as { users: AdminUserRow[] };
    expect(people.users.find((p) => p.id === second.id)!.units).toHaveLength(3);
    expect(people.users.find((p) => p.id === first.id)!.units).toHaveLength(0);
    expect((await admin.put(`/api/course-units/${units[0].id}/lecturer`, { lecturerId: (await makeUser({ role: 'student' })).id })).status).toBe(400);
  });

  it('a lecturer who still teaches units cannot be given another role until they are reassigned', async () => {
    const { client: admin } = await signedIn('admin');
    const lecturer = await makeUser({ role: 'lecturer' });
    await createUnitFor(lecturer.id);
    const res = await admin.patch(`/api/admin/users/${lecturer.id}`, { role: 'admin' });
    expect(res.status).toBe(409);
  });
});

describe('issue 3: Google Meet links', () => {
  it('lecturers can set the Meet link on their own units only, and only https meet.google.com links', async () => {
    const { client: lecturer, user } = await signedIn('lecturer');
    const unit = await createUnitFor(user.id, { meetUrl: '' });
    for (const bad of ['http://meet.google.com/abc-defg-hij', 'https://meet.google.com.evil.com/abc-defg-hij', 'https://zoom.us/j/1', 'https://meet.google.com/', 'javascript:alert(1)', 'https://user:pw@meet.google.com/abc-defg-hij']) {
      expect((await lecturer.put(`/api/course-units/${unit.id}/meet-link`, { meetUrl: bad })).status, bad).toBe(400);
    }
    const ok = await lecturer.put(`/api/course-units/${unit.id}/meet-link`, { meetUrl: 'https://meet.google.com/aaa-bbbb-ccc' });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { unit: CourseUnit }).unit.meetUrl).toBe('https://meet.google.com/aaa-bbbb-ccc');
    expect((await lecturer.put(`/api/course-units/${unit.id}/meet-link`, { meetUrl: '' })).status).toBe(200); // removing it

    const { client: other } = await signedIn('lecturer');
    expect((await other.put(`/api/course-units/${unit.id}/meet-link`, { meetUrl: 'https://meet.google.com/eee-ffff-ggg' })).status).toBe(403);
    const { client: student } = await signedIn('student');
    expect((await student.put(`/api/course-units/${unit.id}/meet-link`, { meetUrl: 'https://meet.google.com/eee-ffff-ggg' })).status).toBe(403);
  });

  it('the Meet link changes nothing else about the unit', async () => {
    const { client: lecturer, user } = await signedIn('lecturer');
    const unit = await createUnitFor(user.id, { title: 'Operating Systems' });
    const res = await lecturer.put(`/api/course-units/${unit.id}/meet-link`, { meetUrl: 'https://meet.google.com/hhh-iiii-jjj', title: 'Hacked' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { unit: CourseUnit }).unit.title).toBe('Operating Systems');
  });

  it('gives the link only to students registered for the unit', async () => {
    const lecturer = await makeUser({ role: 'lecturer' });
    const unit = await createUnitFor(lecturer.id, { meetUrl: 'https://meet.google.com/kkk-llll-mmm' });
    const { client: student } = await signedIn('student'); // BAIT student

    const before = (await myUnits(student)).find((u) => u.id === unit.id)!;
    expect(before.meetUrl).toBeNull();
    expect((await student.post('/api/enrollments', { courseUnitIds: [unit.id] })).status).toBe(200);
    const after = (await myUnits(student)).find((u) => u.id === unit.id)!;
    expect(after.enrolled).toBe(true);
    expect(after.meetUrl).toBe('https://meet.google.com/kkk-llll-mmm');
  });
});

describe('module registration', () => {
  it('students only see and register for their own programme', async () => {
    const lecturer = await makeUser({ role: 'lecturer' });
    const bsph = await createUnitFor(lecturer.id, { programmeCode: 'BSPH', code: 'BSPH3001' });
    const { client: student } = await signedIn('student'); // BAIT
    expect((await myUnits(student)).some((u) => u.id === bsph.id)).toBe(false);
    expect((await student.post('/api/enrollments', { courseUnitIds: [bsph.id] })).status).toBe(403);
  });

  it('closes registration and dropping when the semester has ended', async () => {
    const { client: admin } = await signedIn('admin');
    const created = await admin.post('/api/semesters', { name: `Old semester ${Math.random()}`, startDate: '2020-01-06', endDate: '2020-05-01' });
    const old = ((await created.json()) as { semesters: Semester[] }).semesters.find((s) => s.startDate === '2020-01-06')!;
    expect(old.status).toBe('closed');
    const lecturer = await makeUser({ role: 'lecturer' });
    const unit = await createUnitFor(lecturer.id, { semesterId: old.id });
    const { client: student } = await signedIn('student');
    const res = await student.post('/api/enrollments', { courseUnitIds: [unit.id] });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe('semester_closed');
  });

  it('students cannot drop modules themselves; an administrator’s drop keeps the record and re-registering restores it', async () => {
    const { client: lecturer, user: lecturerUser } = await signedIn('lecturer');
    const unit = await createUnitFor(lecturerUser.id);
    const { client: student, user } = await signedIn('student');
    await student.post('/api/enrollments', { courseUnitIds: [unit.id] });
    expect((await student.request('DELETE', `/api/enrollments/${unit.id}`)).status).toBe(403);
    const { client: admin } = await signedIn('admin');
    expect((await admin.request('DELETE', `/api/course-units/${unit.id}/students/${user.id}`)).status).toBe(200);
    const row = await env.DB.prepare('SELECT status FROM enrollments WHERE student_id = ? AND course_unit_id = ?').bind(user.id, unit.id).first<{ status: string }>();
    expect(row?.status).toBe('dropped');
    await student.post('/api/enrollments', { courseUnitIds: [unit.id] });
    const list = (await (await lecturer.get(`/api/course-units/${unit.id}/students`)).json()) as { students: Array<{ id: string }> };
    expect(list.students.map((s) => s.id)).toContain(user.id);
  });

  it('a unit with registered students cannot be deleted or moved', async () => {
    const lecturer = await makeUser({ role: 'lecturer' });
    const unit = await createUnitFor(lecturer.id);
    const { client: student } = await signedIn('student');
    await student.post('/api/enrollments', { courseUnitIds: [unit.id] });
    const { client: admin } = await signedIn('admin');
    expect((await admin.request('DELETE', `/api/course-units/${unit.id}`)).status).toBe(409);
    const created = await admin.post('/api/semesters', { name: `Next ${Math.random()}`, startDate: null, endDate: null });
    const next = ((await created.json()) as { semesters: Semester[] }).semesters.find((s) => s.name.startsWith('Next') && s.unitCount === 0)!;
    const moved = await admin.patch(`/api/course-units/${unit.id}`, { ...unitBody(), code: unit.code, semesterId: next.id, lecturerId: lecturer.id });
    expect(moved.status).toBe(409);
  });

  it('only the unit’s lecturer or an admin sees the class list; admins can add by registration number', async () => {
    const { client: lecturer, user: lecturerUser } = await signedIn('lecturer');
    const unit = await createUnitFor(lecturerUser.id);
    const { client: other } = await signedIn('lecturer');
    expect((await other.get(`/api/course-units/${unit.id}/students`)).status).toBe(403);

    const { client: admin } = await signedIn('admin');
    const student = await makeUser({ role: 'student', regNumber: 'BSPH/2025/050' });
    expect((await admin.post(`/api/course-units/${unit.id}/students`, { regNumber: 'bsph/2025/050' })).status).toBe(201);
    expect((await lecturer.post(`/api/course-units/${unit.id}/students`, { regNumber: 'BSPH/2025/050' })).status).toBe(403);
    const list = (await (await lecturer.get(`/api/course-units/${unit.id}/students`)).json()) as { students: Array<{ id: string }> };
    expect(list.students.map((s) => s.id)).toContain(student.id);
  });
});

describe('semesters (issue 10)', () => {
  it('the active semester name is the portal-wide label, and only admins change it', async () => {
    const { client: admin } = await signedIn('admin');
    const created = await admin.post('/api/semesters', { name: 'Semester Two, 2026/2027', startDate: '2027-01-11', endDate: '2027-05-14' });
    expect(created.status).toBe(201);
    const two = ((await created.json()) as { semesters: Semester[] }).semesters.find((s) => s.name === 'Semester Two, 2026/2027')!;

    const { client: lecturer } = await signedIn('lecturer');
    expect((await lecturer.post(`/api/semesters/${two.id}/activate`)).status).toBe(403);

    const original = await activeSemesterId();
    expect((await admin.post(`/api/semesters/${two.id}/activate`)).status).toBe(200);
    const config = (await (await new Client().get('/api/public/config')).json()) as { activeSemester: string };
    expect(config.activeSemester).toBe('Semester Two, 2026/2027');
    await admin.post(`/api/semesters/${original}/activate`);
  });

  it('refuses to delete the active semester', async () => {
    const { client: admin } = await signedIn('admin');
    expect((await admin.request('DELETE', `/api/semesters/${await activeSemesterId()}`)).status).toBe(400);
  });
});

describe('lecture card timing (Kampala time)', () => {
  // Monday 2026-12-14. Kampala is UTC+3, so 09:00 Kampala = 06:00 UTC.
  it('is Locked before the start, Join Meet during, and Expired after', () => {
    expect(lectureStatus('Monday', '09:00', '12:00', new Date('2026-12-14T05:59:00Z')).label).toBe('Locked');
    const live = lectureStatus('Monday', '09:00', '12:00', new Date('2026-12-14T07:30:00Z'));
    expect(live.label).toBe('Join Meet');
    expect(live.timerText).toBe('Ends in 01h 30m 00s');
    expect(lectureStatus('Monday', '09:00', '12:00', new Date('2026-12-14T09:00:00Z')).label).toBe('Expired');
  });

  it('uses the current Monday-to-Sunday week', () => {
    expect(lectureStatus('Monday', '09:00', '12:00', new Date('2026-12-20T22:30:00Z')).targetDate).toBe('2026-12-21');
    expect(lectureStatus('Friday', '09:00', '12:00', new Date('2026-12-16T08:00:00Z')).targetDate).toBe('2026-12-18');
  });
});

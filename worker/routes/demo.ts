// Demo data (issue 6). Administrator-only.
//
// Loads, for BAIT in the active semester: 4 course units with Google Meet links,
// day, time and room; the chosen student registered in all 4; 6 weeks of
// classes with mixed attendance; 2 published coursework items with marks;
// 1 upcoming exam; 3 lecture-note PDFs (in R2); 2 verified payments and 1
// pending payment.
//
// Every row is tagged is_demo = 1 and has a fixed id, so loading twice
// creates no duplicates and "Remove demo data" deletes only tagged rows.
// User accounts are never created or changed. A fee is only added (tagged)
// when the student has none of their own for the semester.

import { Hono } from 'hono';
import { z } from 'zod';
import { teachingWeek } from '../../shared/academics';
import { normaliseRegNumber } from '../../shared/programmes';
import { kampalaToday, WEEK_DAYS, type WeekDay } from '../../shared/schedule';
import type { AppEnv } from '../env';
import { ApiError, nowIso, readJson } from '../lib/http';
import { requireRole, signedInUser } from '../lib/session';
import { audit } from '../lib/users';

export const demoRoutes = new Hono<AppEnv>();
demoRoutes.use(requireRole('admin'));

const UNITS: Array<{ n: number; code: string; title: string; day: WeekDay; start: string; end: string; room: string; credits: number; meeting: string }> = [
  { n: 1, code: 'BAIT9901', title: 'Software Engineering (demo)', day: 'Monday', start: '09:00', end: '12:00', room: 'Lab 3', credits: 4, meeting: 'sle-demo-mon' },
  { n: 2, code: 'BAIT9902', title: 'Database Systems (demo)', day: 'Tuesday', start: '14:00', end: '17:00', room: 'Lab 1', credits: 4, meeting: 'dbs-demo-tue' },
  { n: 3, code: 'BAIT9903', title: 'Computer Networks (demo)', day: 'Wednesday', start: '09:00', end: '11:00', room: 'Room 204', credits: 3, meeting: 'net-demo-wed' },
  { n: 4, code: 'BAIT9904', title: 'Web Application Development (demo)', day: 'Thursday', start: '14:00', end: '16:00', room: 'Lab 2', credits: 3, meeting: 'web-demo-thu' },
];

// Classes attended per week, out of 4: weeks above 80% and weeks below 50%.
const ATTENDED_PER_WEEK = [4, 4, 1, 3, 1, 4];

const DEMO_TABLES = [
  'grades',
  'submissions',
  'assessments',
  'missed_class_summaries',
  'attendance',
  'class_sessions',
  'materials',
  'enrollments',
  'payments',
  'tuition_accounts',
  'events',
  'notifications',
  'messages',
] as const;

/** A small, valid one-page PDF with a title and a few lines of text. */
function makePdf(title: string, lines: string[]): Uint8Array {
  const esc = (s: string) => s.replace(/[\\()]/g, (m) => `\\${m}`).replace(/[^\x20-\x7e]/g, '-');
  const text = [`BT /F1 18 Tf 72 760 Td (${esc(title)}) Tj ET`, ...lines.map((l, i) => `BT /F1 11 Tf 72 ${724 - i * 18} Td (${esc(l)}) Tj ET`)].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
}

/** The latest date on `day` that is strictly before today (Kampala). */
function lastPast(day: WeekDay, today: string): string {
  const todayIndex = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  let back = todayIndex - WEEK_DAYS.indexOf(day);
  if (back <= 0) back += 7;
  return addDays(today, -back);
}

demoRoutes.get('/demo', async (c) => {
  const counts: Record<string, number> = {};
  for (const table of [...DEMO_TABLES, 'course_units']) {
    const row = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE is_demo = 1`).first<{ n: number }>();
    counts[table] = row?.n ?? 0;
  }
  return c.json({ loaded: counts.course_units > 0, counts });
});

demoRoutes.post('/demo', async (c) => {
  const admin = signedInUser(c);
  const body = await readJson(c, z.object({ studentRegNumber: z.string().trim().min(2).max(48), lecturerId: z.string().min(1).max(64) }));
  const db = c.env.DB;

  const [student, lecturer, semester] = await Promise.all([
    db.prepare(`SELECT id, display_name, email FROM users WHERE reg_number = ? AND role = 'student' AND status != 'disabled'`)
      .bind(normaliseRegNumber(body.studentRegNumber))
      .first<{ id: string; display_name: string; email: string | null }>(),
    db.prepare(`SELECT id FROM users WHERE id = ? AND role = 'lecturer' AND status != 'disabled'`).bind(body.lecturerId).first<{ id: string }>(),
    db.prepare('SELECT id, start_date FROM semesters WHERE is_active = 1').first<{ id: string; start_date: string | null }>(),
  ]);
  if (!student) throw new ApiError(404, 'No active student has that registration number.', 'not_found');
  if (!lecturer) throw new ApiError(400, 'Choose an active lecturer for the demo units.', 'invalid_input');
  if (!semester) throw new ApiError(400, 'Set an active semester first.', 'no_semester');

  const existing = await db.prepare(`SELECT student_id FROM enrollments WHERE is_demo = 1 LIMIT 1`).first<{ student_id: string }>();
  if (existing && existing.student_id !== student.id) {
    throw new ApiError(409, 'Demo data is already loaded for another student. Remove it first.', 'other_student');
  }

  const clash = await db
    .prepare(
      `SELECT code FROM course_units WHERE is_demo = 0 AND programme_code = 'BAIT' AND semester_id = ? AND code IN (${UNITS.map(() => '?').join(',')})`
    )
    .bind(semester.id, ...UNITS.map((u) => u.code))
    .first<{ code: string }>();
  if (clash) throw new ApiError(409, `A real unit already uses the demo code ${clash.code} in this semester.`, 'code_clash');

  const now = nowIso();
  const today = kampalaToday().isoDate;
  const s: D1PreparedStatement[] = [];
  const ignore = (sql: string, ...args: unknown[]) => s.push(db.prepare(sql).bind(...args));

  for (const u of UNITS) {
    const unitId = `demo-unit-${u.n}`;
    ignore(
      `INSERT INTO course_units (id, code, title, programme_code, semester_id, credits, schedule_day, start_time, end_time, room, meet_url, lecturer_id, is_demo, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'BAIT', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT DO NOTHING`,
      unitId, u.code, u.title, semester.id, u.credits, u.day, u.start, u.end, u.room, `https://meet.google.com/${u.meeting}`, lecturer.id, admin.id, now, now
    );
    ignore(
      `INSERT INTO enrollments (student_id, course_unit_id, status, enrolled_at, changed_by, is_demo) VALUES (?, ?, 'enrolled', ?, ?, 1) ON CONFLICT DO NOTHING`,
      student.id, unitId, now, admin.id
    );

    // Six weeks of classes, most recent last.
    const latest = lastPast(u.day, today);
    for (let w = 0; w < 6; w++) {
      const date = addDays(latest, -7 * (5 - w));
      const sessionId = `demo-session-${u.n}-${w + 1}`;
      const present = u.n <= ATTENDED_PER_WEEK[w];
      const fromMeet = u.n % 2 === 1; // half the units online (Meet report), half physical (manual)
      ignore(
        `INSERT INTO class_sessions (id, course_unit_id, session_date, week_number, source, meet_imported_at, present_count, total_count, saved_by, saved_at, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1) ON CONFLICT DO NOTHING`,
        sessionId, unitId, date, teachingWeek(date, semester.start_date), fromMeet ? 'meet_report' : 'manual', fromMeet ? now : null, present ? 1 : 0, lecturer.id, now
      );
      ignore(
        `INSERT INTO attendance (session_id, student_id, status, source, meet_minutes, meet_name, saved_by, saved_at, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
        sessionId, student.id, present ? 'present' : 'absent', fromMeet ? 'meet_report' : 'manual',
        fromMeet ? (present ? 150 : 12) : null, fromMeet && present ? student.display_name : null, lecturer.id, now
      );
      if (!present) {
        ignore(
          `INSERT INTO missed_class_summaries (id, student_id, session_id, subject, body, created_at, is_demo) VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
          `demo-missed-${u.n}-${w + 1}`, student.id, sessionId, `[${u.code}] Missed class summary — ${date}`,
          `Dear ${student.display_name},\n\nYou were recorded as ABSENT for ${u.code}: ${u.title} on ${date}. (Demo data.)`, now
        );
      }
    }
  }

  // Two marked coursework items and one upcoming exam, on the first two units.
  const assessments = [
    { id: 'demo-assess-cw1', unit: 1, title: 'Coursework 1: Requirements specification', type: 'coursework', max: 50, weight: 20, due: addDays(today, -21), score: 41 },
    { id: 'demo-assess-cw2', unit: 2, title: 'Coursework 1: ER modelling', type: 'coursework', max: 30, weight: 20, due: addDays(today, -10), score: 22 },
    { id: 'demo-assess-exam', unit: 1, title: 'Final examination', type: 'exam', max: 100, weight: 60, due: addDays(today, 14), score: null },
  ];
  for (const a of assessments) {
    ignore(
      `INSERT INTO assessments (id, course_unit_id, title, type, max_score, weight_percent, due_date, instructions, allow_download, allow_copy_paste, published, created_by, created_at, updated_at, is_demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
      a.id, `demo-unit-${a.unit}`, a.title, a.type, a.max, a.weight, a.due,
      a.type === 'exam' ? 'Answer any THREE questions.\n\n1. Explain the software development life cycle.\n2. Compare agile and waterfall methods.\n3. Describe unit and integration testing.\n4. Discuss software maintenance.' : 'See the course outline for the full brief. (Demo data.)',
      lecturer.id, now, now
    );
    if (a.score !== null) {
      ignore(
        `INSERT INTO grades (assessment_id, student_id, score, remarks, graded_by, graded_at, is_demo) VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
        a.id, student.id, a.score, 'Good work. (Demo data.)', lecturer.id, now
      );
    }
  }

  // Three lecture-note PDFs, stored in R2.
  const notes = [
    { n: 1, unit: 1, title: 'Week 1: Introduction to software engineering', file: 'week1-introduction.pdf' },
    { n: 2, unit: 2, title: 'Week 2: Relational model and SQL', file: 'week2-relational-model.pdf' },
    { n: 3, unit: 3, title: 'Week 3: The OSI and TCP/IP models', file: 'week3-network-models.pdf' },
  ];
  for (const m of notes) {
    const id = `demo-material-${m.n}`;
    const key = `materials/demo-unit-${m.unit}/${id}/${m.file}`;
    const pdf = makePdf(m.title, ['St. Lawrence University - demonstration lecture notes.', 'This file was created by the "Load demo data" action.', 'It is removed with "Remove demo data".']);
    await c.env.FILES.put(key, pdf, { httpMetadata: { contentType: 'application/pdf' } });
    ignore(
      `INSERT INTO materials (id, course_unit_id, title, category, file_key, file_name, file_size, mime_type, published, uploaded_by, created_at, updated_at, is_demo)
       VALUES (?, ?, ?, 'lecture_notes', ?, ?, ?, 'application/pdf', 1, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
      id, `demo-unit-${m.unit}`, m.title, key, m.file, pdf.byteLength, lecturer.id, now, now
    );
  }

  // Tuition: a demo fee only if the student has none of their own this semester.
  ignore(
    `INSERT INTO tuition_accounts (student_id, semester_id, fee, manual_clearance, note, updated_by, updated_at, is_demo)
     VALUES (?, ?, 2000000, 0, 'Demo fee', ?, ?, 1) ON CONFLICT DO NOTHING`,
    student.id, semester.id, admin.id, now
  );
  const payments = [
    { id: 'demo-pay-1', amount: 900_000, method: 'bank_transfer', ref: 'DEMO-BANK-0001', paidOn: addDays(today, -40), status: 'verified' },
    { id: 'demo-pay-2', amount: 700_000, method: 'mobile_money', ref: 'DEMO-MM-0002', paidOn: addDays(today, -12), status: 'verified' },
    { id: 'demo-pay-3', amount: 400_000, method: 'mobile_money', ref: 'DEMO-MM-0003', paidOn: addDays(today, -1), status: 'pending' },
  ];
  for (const p of payments) {
    ignore(
      `INSERT INTO payments (id, student_id, semester_id, amount, method, reference, paid_on, status, submitted_by, submitted_at, reviewed_by, reviewed_at, is_demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING`,
      p.id, student.id, semester.id, p.amount, p.method, p.ref, p.paidOn, p.status, student.id, now,
      p.status === 'verified' ? admin.id : null, p.status === 'verified' ? now : null
    );
  }

  for (let i = 0; i < s.length; i += 50) await db.batch(s.slice(i, i + 50));
  await audit(db, admin.id, 'demo.load', undefined, { studentId: student.id, lecturerId: lecturer.id });
  return c.json({ ok: true });
});

/** Deletes only rows tagged as demo data (and their R2 files). Real data is never touched. */
demoRoutes.delete('/demo', async (c) => {
  const admin = signedInUser(c);
  const db = c.env.DB;
  const { results: files } = await db
    .prepare('SELECT file_key FROM materials WHERE is_demo = 1 AND file_key IS NOT NULL')
    .all<{ file_key: string }>();
  if (files.length) await c.env.FILES.delete(files.map((f) => f.file_key));

  await db.batch(DEMO_TABLES.map((table) => db.prepare(`DELETE FROM ${table} WHERE is_demo = 1`)));

  // Demo units go too, unless real records were added to them since (those are kept, with their unit).
  const realChildren = ['enrollments', 'class_sessions', 'assessments', 'materials', 'events'];
  const kept = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM course_units u WHERE u.is_demo = 1 AND (${realChildren
        .map((t) => `EXISTS (SELECT 1 FROM ${t} x WHERE x.course_unit_id = u.id)`)
        .join(' OR ')})`
    )
    .first<{ n: number }>();
  await db
    .prepare(
      `DELETE FROM course_units WHERE is_demo = 1 AND NOT (${realChildren
        .map((t) => `EXISTS (SELECT 1 FROM ${t} x WHERE x.course_unit_id = course_units.id)`)
        .join(' OR ')})`
    )
    .run();
  await audit(db, admin.id, 'demo.remove', undefined, { keptUnits: kept?.n ?? 0 });
  return c.json({ ok: true, keptUnits: kept?.n ?? 0 });
});

// Reads a Google Meet attendance report (the Google Sheet Meet sends the host after a
// class, downloaded as CSV) and matches the people in it to the students registered
// for the unit.
//
// Reports vary: some start with a few lines about the meeting before the attendance
// table, the name can be one column or split into first and last name, durations can
// be plain minutes ("65") or written out ("1 hr 5 min"), and a person who leaves and
// rejoins can have several rows. This parser finds the table by its column names,
// ignores columns it does not need, and adds up each person's minutes.

export interface MeetParticipant {
  /** Name as shown in Meet, e.g. "Kasule Ismail". */
  name: string;
  email: string | null;
  minutes: number;
  firstJoin: string | null;
  lastLeave: string | null;
}

export interface ParsedMeetReport {
  participants: MeetParticipant[];
  /** Data rows that were skipped because they had no name or email. */
  skippedRows: number;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows;
}

const key = (header: string) => header.toLowerCase().replace(/[^a-z]/g, '');

interface Columns {
  name: number;
  firstName: number;
  lastName: number;
  email: number;
  duration: number;
  durationInSeconds: boolean;
  join: number;
  leave: number;
}

function findColumns(header: string[]): Columns | null {
  const keys = header.map(key);
  const find = (test: (k: string) => boolean) => keys.findIndex(test);
  const duration = (() => {
    // Prefer "Total duration" if both exist.
    const total = find((k) => k.includes('total') && k.includes('duration'));
    return total >= 0 ? total : find((k) => k.includes('duration'));
  })();
  const columns: Columns = {
    // "Name", "Full name", "Display name", "Participant"
    name: find((k) => k.startsWith('name') || k === 'fullname' || k === 'displayname' || k === 'participant' || k === 'participantname'),
    firstName: find((k) => k === 'firstname' || k === 'givenname'),
    lastName: find((k) => k === 'lastname' || k === 'surname' || k === 'familyname'),
    email: find((k) => k.includes('email')),
    duration,
    durationInSeconds: duration >= 0 && keys[duration].includes('second'),
    // "Time joined", "Join time"
    join: find((k) => k.includes('timejoined') || k.includes('jointime')),
    // "Time exited", "Time left", "Leave time"
    leave: find((k) => k.includes('timeexited') || k.includes('timeleft') || k.includes('leavetime') || k.includes('exittime')),
  };
  const hasPerson = columns.name >= 0 || columns.firstName >= 0 || columns.email >= 0;
  return columns.duration >= 0 && hasPerson ? columns : null;
}

/**
 * Minutes from "65", "65.5", "1 hr 5 min", "1h 5m 30s", "45 min" or "1:05:30"
 * (a bare "1:05" is read as hours and minutes). Null when it cannot be read.
 */
export function parseDurationMinutes(raw: string, bareNumberIsSeconds = false): number | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;
  const clock = text.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]) + Number(clock[3] ?? 0) / 60;
  const parts = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/g)];
  if (parts.length) {
    return parts.reduce((total, [, n, unit]) => total + (unit.startsWith('h') ? Number(n) * 60 : unit.startsWith('m') ? Number(n) : Number(n) / 60), 0);
  }
  if (/^\d+(\.\d+)?$/.test(text)) return bareNumberIsSeconds ? Number(text) / 60 : Number(text);
  return null;
}

/** Throws an Error with a plain explanation when the file is not an attendance report. */
export function parseMeetReport(text: string): ParsedMeetReport {
  const rows = parseCsv(text);
  let headerIndex = -1;
  let columns: Columns | null = null;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    columns = findColumns(rows[i]);
    if (columns) {
      headerIndex = i;
      break;
    }
  }
  if (!columns) {
    throw new Error(
      'This does not look like a Google Meet attendance report. It needs a name (or email) column and a duration column. Open the attendance report Meet sent you (or find it in Google Drive), then use File → Download → Comma-separated values (.csv).'
    );
  }

  const people = new Map<string, MeetParticipant>();
  let skippedRows = 0;
  for (const row of rows.slice(headerIndex + 1)) {
    const cell = (index: number) => (index >= 0 ? (row[index] ?? '').trim() : '');
    const email = cell(columns.email).toLowerCase() || null;
    const name = cell(columns.name) || [cell(columns.firstName), cell(columns.lastName)].filter(Boolean).join(' ') || email || '';
    if (!name) {
      if (row.some((value) => value !== '')) skippedRows++;
      continue;
    }
    const minutes = parseDurationMinutes(cell(columns.duration), columns.durationInSeconds) ?? 0;
    const join = cell(columns.join) || null;
    const leave = cell(columns.leave) || null;
    const id = email ?? `name:${normaliseName(name)}`;
    const existing = people.get(id);
    if (existing) {
      existing.minutes += minutes;
      existing.firstJoin ??= join;
      existing.lastLeave = leave ?? existing.lastLeave;
    } else {
      people.set(id, { name, email, minutes, firstJoin: join, lastLeave: leave });
    }
  }
  return {
    participants: [...people.values()].map((p) => ({ ...p, minutes: Math.round(p.minutes) })),
    skippedRows,
  };
}

/** Lower-case, single-spaced, without a trailing "(Original Name)" part. */
export function normaliseName(name: string): string {
  return name
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export interface RosterStudent {
  id: string;
  displayName: string;
  email: string | null;
}

export interface MeetMatch {
  studentId: string;
  participant: MeetParticipant;
  matchedBy: 'email' | 'name' | 'lecturer';
}

/**
 * Matches participants to registered students: by email first, then by exact
 * full name (ignoring case and extra spaces). Each student is matched at most
 * once; anything left over is returned as unmatched for the lecturer.
 */
export function matchParticipants(
  participants: MeetParticipant[],
  students: RosterStudent[]
): { matches: MeetMatch[]; unmatched: MeetParticipant[] } {
  const byEmail = new Map(students.filter((s) => s.email).map((s) => [s.email!.toLowerCase(), s]));
  const byName = new Map<string, RosterStudent[]>();
  for (const s of students) {
    const k = normaliseName(s.displayName);
    byName.set(k, [...(byName.get(k) ?? []), s]);
  }
  const taken = new Set<string>();
  const matches: MeetMatch[] = [];
  const unmatched: MeetParticipant[] = [];

  // Email matches first, so a name clash cannot steal an email-matched student.
  const remaining: MeetParticipant[] = [];
  for (const p of participants) {
    const s = p.email ? byEmail.get(p.email) : undefined;
    if (s && !taken.has(s.id)) {
      taken.add(s.id);
      matches.push({ studentId: s.id, participant: p, matchedBy: 'email' });
    } else {
      remaining.push(p);
    }
  }
  for (const p of remaining) {
    const candidates = (byName.get(normaliseName(p.name)) ?? []).filter((s) => !taken.has(s.id));
    // Two registered students with the same name cannot be told apart: leave it to the lecturer.
    if (candidates.length === 1) {
      taken.add(candidates[0].id);
      matches.push({ studentId: candidates[0].id, participant: p, matchedBy: 'name' });
    } else {
      unmatched.push(p);
    }
  }
  return { matches, unmatched };
}

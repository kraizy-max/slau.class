// Reads a Zoom "participants" report (CSV downloaded by the meeting host after a
// class) and matches the people in it to the students registered for the unit.
//
// Zoom's exports vary: some start with a meeting-summary block before the
// participant table, columns come in different orders, extra columns appear,
// and a person who drops and rejoins has several rows. This parser finds the
// participant header row by its column names, ignores columns it does not need,
// and adds up each person's minutes.

export interface ZoomParticipant {
  /** Name as shown in Zoom, e.g. "Kasule Ismail". */
  name: string;
  email: string | null;
  minutes: number;
  firstJoin: string | null;
  lastLeave: string | null;
}

export interface ParsedZoomReport {
  participants: ZoomParticipant[];
  /** Data rows that were skipped because they had no name. */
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
  email: number;
  duration: number;
  join: number;
  leave: number;
}

function findColumns(header: string[]): Columns | null {
  const keys = header.map(key);
  const find = (test: (k: string) => boolean) => keys.findIndex(test);
  const columns = {
    // "Name (Original Name)", "Name", "Participant", "User Name"
    name: find((k) => k.startsWith('name') || k === 'participant' || k === 'username' || k === 'participantname'),
    email: find((k) => k.includes('email')),
    // Prefer "Total Duration (Minutes)" if both exist.
    duration: (() => {
      const total = find((k) => k.includes('total') && k.includes('duration'));
      return total >= 0 ? total : find((k) => k.includes('duration'));
    })(),
    join: find((k) => k.includes('jointime')),
    leave: find((k) => k.includes('leavetime')),
  };
  return columns.name >= 0 && columns.duration >= 0 ? columns : null;
}

/** Throws an Error with a plain explanation when the file is not a participant report. */
export function parseZoomReport(text: string): ParsedZoomReport {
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
      'This does not look like a Zoom participant report. It needs a name column and a duration (minutes) column. In Zoom, open Reports → Usage → Participants and export as CSV.'
    );
  }

  const people = new Map<string, ZoomParticipant>();
  let skippedRows = 0;
  for (const row of rows.slice(headerIndex + 1)) {
    const name = (row[columns.name] ?? '').trim();
    if (!name) {
      if (row.some((cell) => cell !== '')) skippedRows++;
      continue;
    }
    const email = columns.email >= 0 ? (row[columns.email] ?? '').trim().toLowerCase() || null : null;
    const minutes = Number.parseFloat((row[columns.duration] ?? '').replace(/[^\d.]/g, ''));
    const join = columns.join >= 0 ? row[columns.join] || null : null;
    const leave = columns.leave >= 0 ? row[columns.leave] || null : null;
    const id = email ?? `name:${normaliseName(name)}`;
    const existing = people.get(id);
    if (existing) {
      existing.minutes += Number.isFinite(minutes) ? minutes : 0;
      existing.firstJoin ??= join;
      existing.lastLeave = leave ?? existing.lastLeave;
    } else {
      people.set(id, { name, email, minutes: Number.isFinite(minutes) ? minutes : 0, firstJoin: join, lastLeave: leave });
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

export interface ZoomMatch {
  studentId: string;
  participant: ZoomParticipant;
  matchedBy: 'email' | 'name' | 'lecturer';
}

/**
 * Matches participants to registered students: by email first, then by exact
 * full name (ignoring case and extra spaces). Each student is matched at most
 * once; anything left over is returned as unmatched for the lecturer.
 */
export function matchParticipants(
  participants: ZoomParticipant[],
  students: RosterStudent[]
): { matches: ZoomMatch[]; unmatched: ZoomParticipant[] } {
  const byEmail = new Map(students.filter((s) => s.email).map((s) => [s.email!.toLowerCase(), s]));
  const byName = new Map<string, RosterStudent[]>();
  for (const s of students) {
    const k = normaliseName(s.displayName);
    byName.set(k, [...(byName.get(k) ?? []), s]);
  }
  const taken = new Set<string>();
  const matches: ZoomMatch[] = [];
  const unmatched: ZoomParticipant[] = [];

  // Email matches first, so a name clash cannot steal an email-matched student.
  const remaining: ZoomParticipant[] = [];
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

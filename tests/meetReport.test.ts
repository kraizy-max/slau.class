import { describe, expect, it } from 'vitest';
import { matchParticipants, parseDurationMinutes, parseMeetReport } from '../shared/meetReport';

// A Google Meet attendance sheet saved as CSV: a few lines about the meeting, a blank line,
// then the attendance table with first and last name columns and written-out durations.
const WITH_SUMMARY = `Meeting title,Meeting code,Date
BAIT1101 Software Engineering,abc-defg-hij,2026-12-14

First name,Last name,Email,Duration,Time joined,Time exited
Isma,,isma@slau.ac.ug,3 hr 3 min,8:58 AM,12:01 PM
Kasule,Ismail,KASULE@student.slau.ac.ug,1 hr 28 min,9:02 AM,10:30 AM
Kasule,Ismail,kasule@student.slau.ac.ug,1 hr 23 min,10:35 AM,11:58 AM
Nakato,Grace,,40 min,9:10 AM,9:50 AM
Okello,Peter,,2 hr 55 min,9:00 AM,11:55 AM
Unknown,Visitor,,2 hr,9:30 AM,11:30 AM
`;

// Another layout: one Name column, plain minutes, different order, an extra column, CRLF line endings, a BOM.
const REORDERED = '﻿Email,Duration (minutes),Name,Department,Time joined,Time left\r\n' +
  'kasule@student.slau.ac.ug,171,Kasule Ismail,IT,09:02,11:58\r\n' +
  ',45,nakato grace,,09:10,09:55\r\n';

const STUDENTS = [
  { id: 's1', displayName: 'Kasule Ismail', email: 'kasule@student.slau.ac.ug' },
  { id: 's2', displayName: 'Nakato Grace', email: null },
  { id: 's3', displayName: 'Okello Peter', email: null },
  { id: 's4', displayName: 'Achieng Mary', email: null },
];

describe('Google Meet attendance report', () => {
  it('finds the table after the meeting lines, joins first and last names, and adds up rejoin minutes', () => {
    const { participants } = parseMeetReport(WITH_SUMMARY);
    const kasule = participants.find((p) => p.email === 'kasule@student.slau.ac.ug')!;
    expect(kasule.name).toBe('Kasule Ismail');
    expect(kasule.minutes).toBe(171);
    expect(participants).toHaveLength(5);
    expect(participants.find((p) => p.name === 'Isma')!.minutes).toBe(183);
  });

  it('reads reordered columns with extras, CRLF line endings and a byte-order mark', () => {
    const { participants } = parseMeetReport(REORDERED);
    expect(participants.map((p) => [p.name, p.minutes])).toEqual([
      ['Kasule Ismail', 171],
      ['nakato grace', 45],
    ]);
  });

  it('reads the different ways a duration is written', () => {
    expect(parseDurationMinutes('65')).toBe(65);
    expect(parseDurationMinutes('1 hr 5 min')).toBe(65);
    expect(parseDurationMinutes('1h 5m 30s')).toBe(65.5);
    expect(parseDurationMinutes('45 min')).toBe(45);
    expect(parseDurationMinutes('2 hr')).toBe(120);
    expect(parseDurationMinutes('01:05:30')).toBe(65.5);
    expect(parseDurationMinutes('1:05')).toBe(65);
    expect(parseDurationMinutes('600', true)).toBe(10);
    expect(parseDurationMinutes('')).toBeNull();
    expect(parseDurationMinutes('n/a')).toBeNull();
  });

  it('uses the email as the name when a report has no name column', () => {
    const { participants } = parseMeetReport('Email,Duration\nkasule@student.slau.ac.ug,90 min\n');
    expect(participants).toEqual([
      { name: 'kasule@student.slau.ac.ug', email: 'kasule@student.slau.ac.ug', minutes: 90, firstJoin: null, lastLeave: null },
    ]);
  });

  it('matches by email first, then exact full name, and lists the rest as unmatched', () => {
    const { participants } = parseMeetReport(WITH_SUMMARY);
    const { matches, unmatched } = matchParticipants(participants, STUDENTS);
    const by = Object.fromEntries(matches.map((m) => [m.studentId, m.matchedBy]));
    expect(by).toEqual({ s1: 'email', s2: 'name', s3: 'name' });
    expect(unmatched.map((u) => u.name).sort()).toEqual(['Isma', 'Unknown Visitor']);
  });

  it('does not guess between two students with the same name', () => {
    const twins = [
      { id: 'a', displayName: 'Nakato Grace', email: null },
      { id: 'b', displayName: 'Nakato Grace', email: null },
    ];
    const { participants } = parseMeetReport(REORDERED);
    const { matches, unmatched } = matchParticipants(participants, twins);
    expect(matches).toHaveLength(0);
    expect(unmatched.map((u) => u.name)).toContain('nakato grace');
  });

  it('explains when the file is not an attendance report', () => {
    expect(() => parseMeetReport('Date,Amount\n2026-01-01,5')).toThrow(/Google Meet attendance report/);
  });
});

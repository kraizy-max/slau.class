import { describe, expect, it } from 'vitest';
import { matchParticipants, parseZoomReport } from '../shared/zoomReport';

// Zoom "Usage → Participants" export: a meeting summary block, a blank line, then the participant table.
const WITH_SUMMARY = `Meeting ID,Topic,Start Time,End Time,User Email,Duration (Minutes),Participants
812 3456 7890,BAIT1101 Software Engineering,12/14/2026 09:00:00 AM,12/14/2026 12:01:00 PM,isma@slau.ac.ug,181,5

Name (Original Name),User Email,Join Time,Leave Time,Duration (Minutes),Guest,Recording Consent
Isma,isma@slau.ac.ug,12/14/2026 08:58:00 AM,12/14/2026 12:01:00 PM,183,No,
Kasule Ismail,KASULE@student.slau.ac.ug,12/14/2026 09:02:11 AM,12/14/2026 10:30:00 AM,88,No,
Kasule Ismail,kasule@student.slau.ac.ug,12/14/2026 10:35:00 AM,12/14/2026 11:58:00 AM,83,No,
"Nakato Grace (Grace's iPhone)",,12/14/2026 09:10:00 AM,12/14/2026 09:50:00 AM,40,Yes,
Okello  Peter,,12/14/2026 09:00:30 AM,12/14/2026 11:55:00 AM,175,Yes,
Unknown Visitor,,12/14/2026 09:30:00 AM,12/14/2026 11:30:00 AM,120,Yes,
`;

// Another layout: different order, "Total Duration", an extra column, Windows line endings, a BOM.
const REORDERED = '﻿User Email,Total Duration (Minutes),Name,Department,Join Time,Leave Time\r\n' +
  'kasule@student.slau.ac.ug,171,Kasule Ismail,IT,09:02,11:58\r\n' +
  ',45,nakato grace,,09:10,09:55\r\n';

const STUDENTS = [
  { id: 's1', displayName: 'Kasule Ismail', email: 'kasule@student.slau.ac.ug' },
  { id: 's2', displayName: 'Nakato Grace', email: null },
  { id: 's3', displayName: 'Okello Peter', email: null },
  { id: 's4', displayName: 'Achieng Mary', email: null },
];

describe('Zoom participant report', () => {
  it('finds the participant table after a meeting summary and adds up rejoin minutes', () => {
    const { participants } = parseZoomReport(WITH_SUMMARY);
    const kasule = participants.find((p) => p.email === 'kasule@student.slau.ac.ug')!;
    expect(kasule.minutes).toBe(171);
    expect(participants).toHaveLength(5);
  });

  it('reads reordered columns with extras, CRLF line endings and a byte-order mark', () => {
    const { participants } = parseZoomReport(REORDERED);
    expect(participants.map((p) => [p.name, p.minutes])).toEqual([
      ['Kasule Ismail', 171],
      ['nakato grace', 45],
    ]);
  });

  it('matches by email first, then exact full name, and lists the rest as unmatched', () => {
    const { participants } = parseZoomReport(WITH_SUMMARY);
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
    const { participants } = parseZoomReport(REORDERED);
    const { matches, unmatched } = matchParticipants(participants, twins);
    expect(matches).toHaveLength(0);
    expect(unmatched.map((u) => u.name)).toContain('nakato grace');
  });

  it('explains when the file is not a participant report', () => {
    expect(() => parseZoomReport('Date,Amount\n2026-01-01,5')).toThrow(/Zoom participant report/);
  });
});

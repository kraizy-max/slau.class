import { useMemo } from 'react';
import { attended } from '../../../shared/academics';
import { WEEK_DAYS } from '../../../shared/schedule';
import type { AttendanceRecordView } from '../../../shared/types';

interface WeekStat {
  week: number;
  present: number;
  late: number;
  excused: number;
  absent: number;
  total: number;
  rate: number;
}

export function weeklyStats(records: AttendanceRecordView[]): WeekStat[] {
  const byWeek = new Map<number, WeekStat>();
  for (const r of records) {
    const w = byWeek.get(r.weekNumber) ?? { week: r.weekNumber, present: 0, late: 0, excused: 0, absent: 0, total: 0, rate: 0 };
    w[r.status] += 1;
    w.total += 1;
    byWeek.set(r.weekNumber, w);
  }
  return [...byWeek.values()]
    .map((w) => ({ ...w, rate: Math.round(((w.total - w.absent) / w.total) * 100) }))
    .sort((a, b) => a.week - b.week);
}

export function overallRate(records: AttendanceRecordView[]): number | null {
  if (!records.length) return null;
  return Math.round((records.filter((r) => attended(r.status)).length / records.length) * 100);
}

/** A line over the teaching weeks: attended share, with the 50% and 80% guide lines. */
export function WeeklyAttendanceChart({ records }: { records: AttendanceRecordView[] }) {
  const weeks = useMemo(() => weeklyStats(records).slice(-12), [records]);
  if (!weeks.length) {
    return <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">No attendance recorded yet.</p>;
  }
  const width = 560;
  const height = 200;
  const pad = { top: 12, right: 8, bottom: 26, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const step = plotW / weeks.length;
  const y = (pct: number) => pad.top + plotH * (1 - pct / 100);
  const x = (i: number) => pad.left + step * i + step / 2;
  const points = weeks.map((w, i) => `${x(i)},${y(w.rate)}`).join(' ');

  return (
    <figure>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Weekly attendance rate">
        {[0, 50, 80, 100].map((g) => (
          <g key={g}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={y(g)}
              y2={y(g)}
              className={g === 50 || g === 80 ? 'stroke-slate-300 dark:stroke-slate-600' : 'stroke-slate-200 dark:stroke-slate-800'}
              strokeDasharray={g === 50 || g === 80 ? '4 4' : undefined}
            />
            <text x={pad.left - 6} y={y(g) + 3} textAnchor="end" className="fill-slate-400 text-[10px] font-inter">
              {g}%
            </text>
          </g>
        ))}
        <defs>
          <linearGradient id="att-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#9E0B1E" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#9E0B1E" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={`${x(0)},${y(0)} ${points} ${x(weeks.length - 1)},${y(0)}`} fill="url(#att-area)" />
        <polyline points={points} fill="none" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" stroke="#9E0B1E" />
        {weeks.map((w, i) => {
          const colour = w.rate >= 80 ? 'fill-emerald-600' : w.rate >= 50 ? 'fill-amber-500' : 'fill-rose-600';
          return (
            <g key={w.week}>
              <title>{`Week ${w.week}: ${w.rate}% · ${w.present} present, ${w.late} late, ${w.excused} excused, ${w.absent} absent`}</title>
              <circle cx={x(i)} cy={y(w.rate)} r={5} className={colour} />
              <text x={x(i)} y={height - 8} textAnchor="middle" className="fill-slate-500 text-[10px] font-inter">
                W{w.week}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap gap-3 text-[11px] text-slate-500 dark:text-slate-400 mt-1">
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> 80% and above</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> 50–79%</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-rose-600" /> Below 50%</span>
      </figcaption>
    </figure>
  );
}

/** Teaching weeks (rows) by weekday (columns), coloured by the share of classes attended. */
export function AttendanceHeatMap({ records }: { records: AttendanceRecordView[] }) {
  const { weeks, cells } = useMemo(() => {
    const cellMap = new Map<string, { total: number; attended: number; dates: Set<string> }>();
    const weekSet = new Set<number>();
    for (const r of records) {
      const dayIndex = (new Date(`${r.sessionDate}T00:00:00Z`).getUTCDay() + 6) % 7;
      const key = `${r.weekNumber}|${dayIndex}`;
      const cell = cellMap.get(key) ?? { total: 0, attended: 0, dates: new Set<string>() };
      cell.total += 1;
      if (attended(r.status)) cell.attended += 1;
      cell.dates.add(r.sessionDate);
      cellMap.set(key, cell);
      weekSet.add(r.weekNumber);
    }
    return { weeks: [...weekSet].sort((a, b) => a - b).slice(-12), cells: cellMap };
  }, [records]);

  if (!weeks.length) {
    return <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">The heat map fills in as attendance is recorded.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table data-no-stack className="border-separate border-spacing-1 text-[10px] font-inter">
        <thead>
          <tr>
            <th />
            {WEEK_DAYS.map((d) => (
              <th key={d} className="font-medium text-slate-500 dark:text-slate-400 px-1">
                {d.slice(0, 3)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w}>
              <th className="font-medium text-slate-500 dark:text-slate-400 pr-1 text-right">W{w}</th>
              {WEEK_DAYS.map((d, i) => {
                const cell = cells.get(`${w}|${i}`);
                const rate = cell ? Math.round((cell.attended / cell.total) * 100) : null;
                const colour =
                  rate === null
                    ? 'bg-slate-100 dark:bg-slate-800/60'
                    : rate >= 80
                      ? 'bg-emerald-500'
                      : rate >= 50
                        ? 'bg-amber-400'
                        : 'bg-rose-500';
                return (
                  <td
                    key={d}
                    title={cell ? `${[...cell.dates].join(', ')}: ${rate}% (${cell.attended}/${cell.total})` : 'No class recorded'}
                    className={`w-8 h-6 rounded ${colour}`}
                  />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 dark:text-slate-400 mt-2">
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Low (&lt;50%)</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Medium</span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> High (≥80%)</span>
      </div>
    </div>
  );
}

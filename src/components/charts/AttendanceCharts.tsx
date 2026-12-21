import { TrendingUp } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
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

// Colour follows the share attended, from red (low) through orange, yellow, olive and green
// to teal and blue (high), like the reference chart this is styled on.
const COLOUR_STOPS: Array<[number, [number, number, number]]> = [
  [0, [224, 72, 90]],
  [22, [240, 138, 60]],
  [38, [242, 182, 50]],
  [52, [156, 184, 60]],
  [64, [126, 182, 164]],
  [82, [63, 179, 207]],
  [100, [77, 185, 255]],
];

/** The colour for an attendance percentage (0-100), blended between the two nearest stops. */
export function rateColour(rate: number): string {
  const value = Math.max(0, Math.min(100, rate));
  for (let i = 1; i < COLOUR_STOPS.length; i++) {
    const [to, toRgb] = COLOUR_STOPS[i];
    if (value <= to) {
      const [from, fromRgb] = COLOUR_STOPS[i - 1];
      const t = (value - from) / (to - from);
      const [r, g, b] = fromRgb.map((c, k) => Math.round(c + (toRgb[k] - c) * t));
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  return `rgb(${COLOUR_STOPS[COLOUR_STOPS.length - 1][1].join(', ')})`;
}

const SCALE_GRADIENT = `linear-gradient(90deg, ${COLOUR_STOPS.map(([at, [r, g, b]]) => `rgb(${r}, ${g}, ${b}) ${at}%`).join(', ')})`;

/** True on a phone-sized screen (under 640px wide). */
function useIsPhone() {
  const query = '(max-width: 639px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setPhone(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, []);
  return phone;
}

/**
 * Says whether an element is on screen, and flips back to false once it has fully left, so a
 * chart can play its animation again each time the person scrolls it back into view (not just
 * when the page opens). People who prefer reduced motion always get the finished chart.
 */
function useInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.3) setInView(true);
          else if (!entry.isIntersecting) setInView(false);
        }
      },
      { threshold: [0, 0.3] }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, inView] as const;
}

/**
 * One rounded bar per teaching week: the coloured fill rises inside a tall track, the
 * percentage sits inside the fill, and a dotted line with a dot per week runs underneath.
 * The share attended is the height and the colour. The bars rise each time the chart scrolls
 * into view, and the colours follow the light or dark theme.
 */
function WeeklyBarChart({ records }: { records: AttendanceRecordView[] }) {
  const [ref, shown] = useInView<HTMLElement>();
  const weeks = useMemo(() => weeklyStats(records).slice(-12), [records]);
  if (!weeks.length) {
    return <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">No attendance recorded yet.</p>;
  }
  // Leaving the screen resets everything at once (no transition), so the next entrance starts clean.
  const move = (properties: string, duration: number, delay: number) =>
    shown ? `${properties} ${duration}s cubic-bezier(0.2, 0.8, 0.2, 1) ${delay}s` : 'none';

  return (
    <figure ref={ref} className="text-slate-900 dark:text-white">
      <figcaption className="inline-flex items-center gap-2 rounded-full bg-slate-100 dark:bg-slate-800 py-1 pl-1 pr-4 text-sm font-semibold">
        <span className="grid place-items-center w-8 h-8 rounded-lg bg-[#6dbf4b]">
          <TrendingUp className="w-4 h-4 text-white" aria-hidden="true" />
        </span>
        Attendance rate
      </figcaption>

      <div role="img" aria-label="Attendance rate for each teaching week" className="mt-5 flex justify-center">
        {weeks.map((w, i) => {
          const colour = rateColour(w.rate);
          const delay = i * 0.07;
          const fillHeight = w.rate === 0 ? '0px' : `max(${w.rate}%, 28px)`;
          const labelInside = w.rate >= 20;
          const labelBottom = w.rate === 0 ? '6px' : `calc(max(${w.rate}%, 28px) + 4px)`;
          return (
            <div
              key={w.week}
              className="flex-1 basis-0 min-w-0 max-w-16 flex flex-col items-center px-2"
              title={`Week ${w.week}: ${w.rate}% · ${w.present} present, ${w.late} late, ${w.excused} excused, ${w.absent} absent`}
            >
              <div className="relative w-full h-56 rounded-full bg-slate-100 dark:bg-slate-800">
                {w.rate > 0 && (
                  <div
                    className="absolute inset-x-0 bottom-0 rounded-full overflow-hidden flex flex-col items-center text-slate-900/85"
                    style={{ height: shown ? fillHeight : '0px', background: colour, transition: move('height', 0.9, delay) }}
                  >
                    {labelInside && (
                      <div className="flex flex-col items-center pt-2" style={{ opacity: shown ? 1 : 0, transition: move('opacity', 0.5, delay + 0.45) }}>
                        <BarLabel rate={w.rate} />
                      </div>
                    )}
                  </div>
                )}
                {!labelInside && (
                  <div
                    className="absolute inset-x-0 flex flex-col items-center text-slate-700 dark:text-white/90"
                    style={{ bottom: shown ? labelBottom : '6px', opacity: shown ? 1 : 0, transition: move('bottom, opacity', 0.9, delay) }}
                  >
                    <BarLabel rate={w.rate} />
                  </div>
                )}
              </div>
              <div className="relative mt-3 h-3 w-full flex items-center justify-center">
                {i > 0 && <span className="absolute left-0 right-1/2 border-t-2 border-dotted border-slate-300 dark:border-white/25" aria-hidden="true" />}
                {i < weeks.length - 1 && <span className="absolute left-1/2 right-0 border-t-2 border-dotted border-slate-300 dark:border-white/25" aria-hidden="true" />}
                <span
                  className="relative w-2.5 h-2.5 rounded-full ring-2 ring-white dark:ring-slate-900"
                  style={{ background: colour, opacity: shown ? 1 : 0, transform: shown ? 'scale(1)' : 'scale(0)', transition: move('opacity, transform', 0.5, delay + 0.5) }}
                />
              </div>
              <div className="mt-1.5 text-[11px] font-inter text-slate-500 dark:text-white/60">W{w.week}</div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex items-center gap-2 text-[10px] text-slate-500 dark:text-white/50 font-inter">
        <span>0%</span>
        <span className="h-1.5 flex-1 rounded-full" style={{ background: SCALE_GRADIENT }} aria-hidden="true" />
        <span>100%</span>
      </div>
    </figure>
  );
}

/**
 * A line over the teaching weeks: attended share, with the 50% and 80% guide lines. The area
 * under the line fades from the university crimson to nothing. Each time the chart scrolls
 * into view the line draws itself, the shading fades in and the dots appear along it.
 */
function WeeklyLineChart({ records }: { records: AttendanceRecordView[] }) {
  const [ref, shown] = useInView<HTMLElement>();
  const fadeId = `area-fade-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const weeks = useMemo(() => weeklyStats(records).slice(-12), [records]);
  const width = 560;
  const height = 200;
  const pad = { top: 12, right: 8, bottom: 26, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const step = plotW / weeks.length;
  const y = (pct: number) => pad.top + plotH * (1 - pct / 100);
  const x = (i: number) => pad.left + step * i + step / 2;
  const points = weeks.map((w, i) => `${x(i)},${y(w.rate)}`).join(' ');
  const area = `${x(0)},${y(0)} ${points} ${x(weeks.length - 1)},${y(0)}`;
  const move = (properties: string, duration: number, delay: number) =>
    shown ? `${properties} ${duration}s cubic-bezier(0.4, 0, 0.2, 1) ${delay}s` : 'none';

  return (
    <figure ref={ref}>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Weekly attendance rate">
        <defs>
          <linearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--area-fade)' }} stopOpacity={0.5} />
            <stop offset="100%" style={{ stopColor: 'var(--area-fade)' }} stopOpacity={0} />
          </linearGradient>
        </defs>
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
        <polygon points={area} fill={`url(#${fadeId})`} style={{ opacity: shown ? 1 : 0, transition: move('opacity', 1, 0.5) }} />
        <polyline
          points={points}
          fill="none"
          strokeWidth={2.5}
          strokeLinejoin="round"
          pathLength={1}
          strokeDasharray={1}
          className="stroke-slate-400 dark:stroke-slate-500"
          style={{ strokeDashoffset: shown ? 0 : 1, transition: move('stroke-dashoffset', 1.2, 0) }}
        />
        {weeks.map((w, i) => {
          const colour = w.rate >= 80 ? 'fill-emerald-600' : w.rate >= 50 ? 'fill-amber-500' : 'fill-rose-600';
          // Each dot appears as the drawing line reaches it.
          const delay = (weeks.length > 1 ? i / (weeks.length - 1) : 0) * 1.0;
          return (
            <g key={w.week}>
              <title>{`Week ${w.week}: ${w.rate}% · ${w.present} present, ${w.late} late, ${w.excused} excused, ${w.absent} absent`}</title>
              <circle
                cx={x(i)}
                cy={y(w.rate)}
                r={5}
                className={colour}
                style={{ transformBox: 'fill-box', transformOrigin: 'center', opacity: shown ? 1 : 0, transform: shown ? 'scale(1)' : 'scale(0)', transition: move('opacity, transform', 0.4, delay) }}
              />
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

/** Phones keep the line graph; larger screens get the rounded bars. */
export function WeeklyAttendanceChart({ records }: { records: AttendanceRecordView[] }) {
  const phone = useIsPhone();
  const hasWeeks = useMemo(() => records.length > 0, [records]);
  if (!hasWeeks) {
    return <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">No attendance recorded yet.</p>;
  }
  return phone ? <WeeklyLineChart records={records} /> : <WeeklyBarChart records={records} />;
}

function BarLabel({ rate }: { rate: number }) {
  return (
    <>
      <span className="font-inter font-bold text-sm leading-none tabular-nums">{rate}</span>
      <span className="text-[10px] font-semibold leading-none mt-0.5">%</span>
    </>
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

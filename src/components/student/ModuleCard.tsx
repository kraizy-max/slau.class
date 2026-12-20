import { api } from '../../lib/api';
import { to12h } from '../../../shared/time';
import { AlertCircle, ExternalLink, Link2Off, Lock, Video } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { lectureStatus } from '../../../shared/schedule';
import type { CourseUnit } from '../../../shared/types';

/**
 * A registered module's card for this week's lecture. It ticks every second and
 * moves between Locked, Join Meet and Expired on the scheduled hours. The card
 * keeps to the essentials: what, when, where, and one action. `compact` is the
 * quiet one-line form used for lectures that have already ended.
 */
export function ModuleCard({ unit, footer, compact = false }: { unit: CourseUnit; footer?: ReactNode; compact?: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const status = useMemo(() => lectureStatus(unit.scheduleDay, unit.startTime, unit.endTime, now), [unit, now]);
  const isLive = status.label === 'Join Meet';
  const isExpired = status.label === 'Expired';
  const shortDay = unit.scheduleDay.slice(0, 3);
  const times = `${to12h(unit.startTime)}–${to12h(unit.endTime)}`;

  if (compact) {
    return (
      <article aria-label={`${unit.code} ${unit.title}`} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
            <span className="font-inter">{unit.code}</span> · {unit.title}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-inter tabular-nums">
            {shortDay} {status.targetDate} · {times}
          </div>
        </div>
        <span className="shrink-0 text-[11px] font-medium text-slate-500 dark:text-slate-400">Ended</span>
      </article>
    );
  }

  return (
    <article
      aria-label={`${unit.code} ${unit.title}`}
      className={`rounded-xl border p-3.5 flex flex-col gap-2.5 bg-white dark:bg-slate-900 ${
        isLive ? 'border-emerald-300 dark:border-emerald-800/80' : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-inter tabular-nums text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-200">{unit.code}</span> · {unit.credits} Cr
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug mt-0.5">{unit.title}</h3>
        </div>
        <span
          className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
            isLive
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
              : isExpired
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                : 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400'
          }`}
        >
          {isLive ? <Video className="w-3 h-3" /> : isExpired ? <AlertCircle className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
          {status.label}
        </span>
      </div>

      <div className="text-xs text-slate-500 dark:text-slate-400">
        <span className="font-inter tabular-nums">
          {shortDay} {status.targetDate} · {times}
        </span>
        {unit.room ? ` · ${unit.room}` : ''}
        <div className="truncate">{unit.lecturerName}</div>
      </div>

      {isLive && (
        <div className="w-full h-1 rounded-full bg-emerald-100 dark:bg-emerald-950/50 overflow-hidden" aria-hidden="true">
          <div className="h-full bg-emerald-600 dark:bg-emerald-500 transition-[width] duration-700" style={{ width: `${status.progressPercent}%` }} />
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-inter tabular-nums text-slate-600 dark:text-slate-300 truncate">{status.timerText}</span>
        {!unit.meetUrl ? (
          // No broken button when the lecturer has not added a link yet.
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
            <Link2Off className="w-3 h-3" /> No link yet
          </span>
        ) : isLive ? (
          <a
            href={unit.meetUrl}
            onClick={() => void api.post(`/course-units/${unit.id}/join`, {}).catch(() => undefined)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#9E0B1E] hover:bg-[#7F0918] text-white transition-colors whitespace-nowrap"
          >
            <Video className="w-3.5 h-3.5" /> Join Meet <ExternalLink className="w-3 h-3" />
          </a>
        ) : null}
      </div>
      {footer}
    </article>
  );
}

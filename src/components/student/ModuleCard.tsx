import { to12h } from '../../../shared/time';
import { AlertCircle, Clock, ExternalLink, Link2Off, Lock, Video } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { lectureStatus } from '../../../shared/schedule';
import type { CourseUnit } from '../../../shared/types';

/**
 * A registered module's card for this week's lecture. It ticks every second and
 * moves between Locked, Join Zoom and Expired on the scheduled hours, as in the
 * prototype. Attendance badges arrive with the attendance stage.
 */
export function ModuleCard({ unit, footer }: { unit: CourseUnit; footer?: ReactNode }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const status = useMemo(() => lectureStatus(unit.scheduleDay, unit.startTime, unit.endTime, now), [unit, now]);
  const isLive = status.label === 'Join Zoom';
  const isExpired = status.label === 'Expired';
  const shortDay = unit.scheduleDay.slice(0, 3);

  return (
    <article
      aria-label={`${unit.code} ${unit.title}`}
      className={`rounded-xl border p-4 flex flex-col justify-between gap-3.5 bg-white dark:bg-slate-900 transition-colors ${
        isLive ? 'border-emerald-300 dark:border-emerald-800/80' : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-inter tabular-nums text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-900 dark:text-white">{unit.code}</span>
            <span aria-hidden="true">·</span>
            <span>{unit.credits} Cr</span>
            <span aria-hidden="true">·</span>
            <span>
              {shortDay} {status.targetDate}
            </span>
          </div>
          <div
            className={`inline-flex items-center gap-1 font-semibold ${
              isLive ? 'text-emerald-700 dark:text-emerald-400' : isExpired ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {isLive ? <Video className="w-3.5 h-3.5" /> : isExpired ? <AlertCircle className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            <span>{status.label}</span>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">{unit.title}</h3>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {unit.scheduleDay} ·{' '}
            <span className="font-inter tabular-nums">
              {to12h(unit.startTime)}–{to12h(unit.endTime)}
            </span>
            {unit.room ? ` · ${unit.room}` : ''} · {unit.lecturerName}
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-inter tabular-nums font-medium ${
                isLive ? 'text-emerald-700 dark:text-emerald-400' : isExpired ? 'text-slate-500 dark:text-slate-400' : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>{status.timerText}</span>
            </span>
            <span className="text-[11px] font-inter tabular-nums text-slate-500 dark:text-slate-400">
              {status.durationMinutes} min ({to12h(unit.startTime)}–{to12h(unit.endTime)})
            </span>
          </div>
          {isLive && (
            <div className="w-full h-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/50 overflow-hidden" aria-hidden="true">
              <div className="h-full bg-emerald-600 dark:bg-emerald-500 transition-[width] duration-700" style={{ width: `${status.progressPercent}%` }} />
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          {isLive ? (
            <span className="text-slate-600 dark:text-slate-300 font-medium">Session open now</span>
          ) : isExpired ? (
            <span>This week’s session has ended</span>
          ) : (
            <span>Awaiting scheduled start</span>
          )}
        </div>
        <div className="shrink-0">
          {!unit.zoomUrl ? (
            // Issue 3: no broken button when the lecturer has not added a link yet.
            <span className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400">
              <Link2Off className="w-3.5 h-3.5" />
              Link not yet added
            </span>
          ) : isLive ? (
            <a
              href={unit.zoomUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#9E0B1E] hover:bg-[#7F0918] text-white transition-colors whitespace-nowrap"
            >
              <Video className="w-3.5 h-3.5" />
              <span>Join Zoom</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          ) : (
            <span
              title={status.message}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border whitespace-nowrap ${
                isExpired
                  ? 'border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {isExpired ? <AlertCircle className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span>{status.label}</span>
            </span>
          )}
        </div>
      </div>
      {footer}
    </article>
  );
}

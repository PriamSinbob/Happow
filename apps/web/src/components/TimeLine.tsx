import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  dayBins,
  dayStarts,
  monthStarts,
  snapTime,
  timeBins,
  windowRange,
  type HappowEvent,
  type TimeWindow,
} from '@happow/core';
import { config } from '../config';
import { useI18n } from '../i18n';
import { FAST_FORWARD, RangeIcon } from './Icons';
import { windowLabel, windowRows } from '../windows';

type Span = Pick<HappowEvent, 'startAt' | 'endAt'>;

interface Props {
  window: TimeWindow;
  onWindow: (id: string) => void;
  now: Date;
  timeZone: string;
  /** Today: the time looked at; null = now. */
  at: Date | null;
  onAt: (at: Date | null) => void;
  /**
   * 14 days: the selected day (0 = today); the future: the selected month (the last step is
   * everything later); null = the whole range.
   */
  day: number | null;
  onDay: (day: number | null) => void;
  /** Events in reach, for the histogram. */
  events: Span[];
  /**
   * Yesterday (PLAN.md step 6): Today's line also runs this far back from now, with the ended
   * events' bars hollow; 0 = from now only.
   */
  backMs?: number;
  /** Ended events in reach, for the bars before now. */
  past?: Span[];
}

const { snapNowMin, stepMin, binMin, carryOverMin } = config.app.timeline;
const PAD = 12;
const TRACK_Y = 46;
const BAR_MAX = 24;

/**
 * The time line under the map: range icons at its left end, then a track from
 * now to the end of the range with a histogram. Today moves in minutes, 14 days by day, the future
 * by month with one last step for everything later.
 */
export function TimeLine(p: Props) {
  const { t, lang } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(220);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const future = 'afterDays' in p.window ? p.window : null;
  const range = windowRange(p.window, p.now, p.timeZone);
  const end = range.to;
  // Steps of a stepped line: days, or the future's months plus "later". 0 = Today's minutes.
  const days = future ? future.months + 1 : 'days' in p.window ? p.window.days : 0;
  const fromMs = range.from.getTime();
  const starts = useMemo(
    () =>
      future
        ? monthStarts(new Date(fromMs), p.timeZone, future.months)
        : days
          ? dayStarts(p.now, p.timeZone, days)
          : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [future, days, future ? fromMs : p.now, p.timeZone],
  );
  // The line's start: now, or earlier when it runs back (Today only).
  const back = days ? 0 : (p.backMs ?? 0);
  const origin = new Date(p.now.getTime() - back);
  const span = Math.max(1, end.getTime() - origin.getTime());
  const xw = Math.max(40, width - 2 * PAD);
  const xOfTime = (d: Date) => PAD + ((d.getTime() - origin.getTime()) / span) * xw;
  const dayW = days ? xw / days : 0;

  const bins = useMemo(
    () =>
      future
        ? starts.slice(0, -1).map((s, i) => {
            const to = starts[i + 1]!.getTime();
            return p.events.filter((e) => {
              const at = Date.parse(e.startAt);
              return at >= s.getTime() && at < to;
            }).length;
          })
        : days
          ? dayBins(p.events, starts, p.now, carryOverMin)
          : timeBins(p.events, p.now, end, binMin),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.events, future, days, starts, p.now.getTime(), end.getTime()],
  );
  const pastBins = useMemo(
    () => (back ? timeBins(p.past ?? [], origin, p.now, binMin) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.past, back, p.now.getTime()],
  );
  const peak = Math.max(1, ...bins, ...pastBins);

  // The axis counts hours the way the language's clock does (19 in Polish, 7 in English), so it
  // agrees with the times on the thumb, the cards and the list. Bare numerals: no AM/PM here.
  const hourFmt = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(lang, { hour: 'numeric', timeZone: p.timeZone });
    return (h: Date) => fmt.formatToParts(h).find((x) => x.type === 'hour')?.value ?? '';
  }, [lang, p.timeZone]);
  const dateFmt = useMemo(
    () => new Intl.DateTimeFormat(lang, { day: 'numeric', timeZone: p.timeZone }),
    [lang, p.timeZone],
  );
  const timeFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit', timeZone: p.timeZone }),
    [lang, p.timeZone],
  );
  const dayMonthFmt = useMemo(
    () => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'numeric', timeZone: p.timeZone }),
    [lang, p.timeZone],
  );
  const monthNumFmt = useMemo(
    () => new Intl.DateTimeFormat('en-GB', { month: 'numeric', timeZone: p.timeZone }),
    [p.timeZone],
  );
  const monthFmt = useMemo(
    () => new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: p.timeZone }),
    [lang, p.timeZone],
  );
  const fullDateFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, {
        day: 'numeric',
        month: 'numeric',
        year: 'numeric',
        timeZone: p.timeZone,
      }),
    [lang, p.timeZone],
  );
  const dayFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, {
        weekday: 'short',
        day: 'numeric',
        month: 'numeric',
        timeZone: p.timeZone,
      }),
    [lang, p.timeZone],
  );

  // Full local hours after now; labels thin out when the day is long and the screen narrow.
  const hours: Date[] = [];
  if (!days) {
    const h = 3_600_000;
    for (let at = Math.ceil(origin.getTime() / h) * h; at <= end.getTime() + 1; at += h)
      hours.push(new Date(at));
  }
  const hourEvery = Math.max(1, Math.ceil(22 / (xw / Math.max(1, span / 3_600_000))));

  const thumbX = days
    ? p.day === null
      ? PAD
      : PAD + (p.day + 0.5) * dayW
    : xOfTime(p.at ?? p.now);
  const atNow = days ? p.day === null : p.at === null;
  const atPast = !days && p.at !== null && p.at < p.now;
  // The future has no end: its whole range and its last step read "from this date on".
  const label = future
    ? p.day === null
      ? `${dayMonthFmt.format(starts[0]!)} →`
      : p.day === future.months
        ? `${fullDateFmt.format(starts[p.day]!)} →`
        : monthFmt.format(starts[p.day]!)
    : days
      ? p.day === null
        ? `${dateFmt.format(starts[0]!)}–${dayMonthFmt.format(new Date(starts[days]!.getTime() - 1))}`
        : p.day === 0
          ? t('window.today')
          : dayFmt.format(starts[p.day]!)
      : atPast && dateFmt.format(p.at!) !== dateFmt.format(p.now)
        ? `${t('timeline.yesterday')} ${timeFmt.format(p.at!)}`
        : timeFmt.format(p.at ?? p.now);

  const pillHalf = Math.max(36, label.length * 3.8 + 14);

  const pick = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    const x = clientX - r.left - PAD;
    if (days) {
      p.onDay(Math.max(0, Math.min(days - 1, Math.floor(x / dayW))));
      return;
    }
    const at = new Date(origin.getTime() + (x / xw) * span);
    const snapped = snapTime(at, p.now, end, { snapNowMin, stepMin }, origin);
    p.onAt(snapped.getTime() === p.now.getTime() ? null : snapped);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pick(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e.clientX);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? -1
          : 0;
    if (e.key === 'Home') {
      e.preventDefault();
      if (days) p.onDay(null);
      else p.onAt(null);
    } else if (dir) {
      e.preventDefault();
      if (days) p.onDay(Math.max(0, Math.min(days - 1, (p.day ?? -1) + dir)));
      else {
        const next = snapTime(
          new Date((p.at ?? p.now).getTime() + dir * binMin * 60_000),
          p.now,
          end,
          { snapNowMin, stepMin },
          origin,
        );
        p.onAt(next.getTime() === p.now.getTime() ? null : next);
      }
    }
  };

  return (
    <div className="timeline">
      <div className="timeline__ranges" role="radiogroup" aria-label={t('window.label')}>
        {config.app.timeWindows.map((w) => {
          const rows = windowRows(w);
          const active = w.id === p.window.id;
          return (
            <button
              key={w.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={windowLabel(t, w)}
              className={`range-btn${active ? ' is-active' : ''}`}
              // Tapping the active range again shows all of it, from now.
              onClick={() => {
                if (!active) p.onWindow(w.id);
                p.onAt(null);
                p.onDay(null);
              }}
            >
              {rows !== null && <RangeIcon rows={rows} />}
            </button>
          );
        })}
      </div>
      <div
        ref={box}
        className="timeline__track"
        role="slider"
        tabIndex={0}
        aria-label={t(future ? 'timeline.month' : 'timeline.label')}
        aria-valuetext={atNow && !days ? t('timeline.now') : label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
      >
        <svg width={width} height={78} aria-hidden>
          <line className="timeline__line" x1={PAD} x2={PAD + xw} y1={TRACK_Y} y2={TRACK_Y} />
          {pastBins.map((n, i) => {
            const w = (binMin * 60_000 * xw) / span;
            const h = (n / peak) * BAR_MAX;
            return (
              <rect
                key={`past-${i}`}
                className="timeline__bar is-past"
                x={PAD + i * w + 1}
                y={TRACK_Y - 3 - h}
                width={Math.max(2, w - 2)}
                height={h}
                rx={1.5}
              />
            );
          })}
          {back > 0 && (
            <line
              className="timeline__now"
              x1={xOfTime(p.now)}
              x2={xOfTime(p.now)}
              y1={TRACK_Y - BAR_MAX - 4}
              y2={TRACK_Y + 7}
            />
          )}
          {bins.map((n, i) => {
            const w = days ? dayW : (binMin * 60_000 * xw) / span;
            const h = (n / peak) * BAR_MAX;
            const active = days && p.day === i;
            return (
              <rect
                key={i}
                className={`timeline__bar${active ? ' is-active' : ''}`}
                x={(days ? PAD : xOfTime(p.now)) + i * w + 1}
                y={TRACK_Y - 3 - h}
                width={Math.max(2, w - 2)}
                height={h}
                rx={1.5}
              />
            );
          })}
          {days
            ? starts.slice(0, -1).map((s, i) => (
                <g key={i} className={p.day === i ? 'is-active' : undefined}>
                  <line
                    className="timeline__tick"
                    x1={PAD + i * dayW}
                    x2={PAD + i * dayW}
                    y1={TRACK_Y + 3}
                    y2={TRACK_Y + 7}
                  />
                  {future ? (
                    i === future.months ? (
                      // Everything later: fast-forward, as on the range's icon.
                      <path
                        className="timeline__ff"
                        d={FAST_FORWARD}
                        transform={`translate(${PAD + (i + 0.5) * dayW - 12} ${TRACK_Y + 2})`}
                      />
                    ) : (
                      <text className="timeline__num" x={PAD + (i + 0.5) * dayW} y={TRACK_Y + 21}>
                        {monthNumFmt.format(s)}
                      </text>
                    )
                  ) : (
                    (days <= 7 || i % 2 === 0) && (
                      <text className="timeline__num" x={PAD + (i + 0.5) * dayW} y={TRACK_Y + 21}>
                        {dateFmt.format(s)}
                      </text>
                    )
                  )}
                </g>
              ))
            : hours.map((h, i) => (
                <g key={h.getTime()}>
                  <line
                    className="timeline__tick"
                    x1={xOfTime(h)}
                    x2={xOfTime(h)}
                    y1={TRACK_Y + 3}
                    y2={TRACK_Y + 7}
                  />
                  {i % hourEvery === 0 && (
                    <text className="timeline__num" x={xOfTime(h)} y={TRACK_Y + 21}>
                      {Number(hourFmt(h))}
                    </text>
                  )}
                </g>
              ))}
          <circle className="timeline__thumb" cx={thumbX} cy={TRACK_Y} r={11} />
          <circle
            className={`timeline__knob${atNow ? ' is-now' : ''}`}
            cx={thumbX}
            cy={TRACK_Y}
            r={4}
          />
        </svg>
        <div
          className="timeline__pill"
          // Centred on the thumb, held inside the track: a long label needs more room at the ends.
          style={{ left: Math.max(pillHalf, Math.min(width - pillHalf, thumbX)) }}
          aria-hidden
        >
          {atNow && !days && <span className="timeline__live" />}
          {label}
        </div>
      </div>
    </div>
  );
}

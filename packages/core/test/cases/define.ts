/**
 * Shared test cases: inputs for `packages/core` functions whose expected outputs are recorded by
 * running this TypeScript (`pnpm core:cases` writes `core.json`). The native apps port these
 * functions and run the same file in their own tests (docs/NATIVE.md, "Shared core or two apps"),
 * so both sides answer the same inputs the same way.
 *
 * In the JSON, instants are ISO strings ("2026-12-10T15:00:00.000Z"), points are
 * `{ lat, lng }`, and each case is `{ args, out }`. A case's key is "module.function". Only
 * plain JSON goes in and out: a wrapper below turns strings into dates and back.
 */
import { afterDay, daysBounds, monthStarts } from '../../src/time.js';
import {
  formatOpeningHours,
  nextOpening,
  openState,
  parseOpeningHours,
} from '../../src/openingHours.js';
import {
  isoWeekday,
  lastRepeatDay,
  weeklyStarts,
  type WeeklyRepeat,
} from '../../src/recurrence.js';
import { dayStarts, snapTime } from '../../src/timeline.js';
import { destination, distanceM, isInOutline, walkingMinutes } from '../../src/geo.js';
import { snapRadius, snapRadiusUp } from '../../src/radius.js';
import { bearing, compassPoint } from '../../src/density.js';
import { activeSeasons, plainText, seasonSpan, weekendWindow } from '../../src/seasons.js';
import {
  cellBlobs,
  cellStrength,
  exportAtlas,
  isNewSession,
  mergeAtlas,
  parseAtlas,
  recordVisit,
  shouldRecordOpen,
  type AtlasCell,
  type AtlasConfig,
  type VisitKind,
} from '../../src/atlas.js';
import { reweigh, topCategories, type DiceSignal, type DiceWeights } from '../../src/dice.js';
import type { LatLng, Season } from '../../src/types.js';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Suite {
  run: (...args: never[]) => unknown;
  args: Json[][];
}

const d = (iso: string) => new Date(iso);
const iso = (t: Date) => t.toISOString();
const week = (v: string) => parseOpeningHours(v)!;

const WAW = 'Europe/Warsaw';
const NY = 'America/New_York';

const HOURS = [
  'Mo-Fr 10:00-22:00; Sa,Su 12:00-02:00',
  '24/7',
  'Mo-Fr 10:00-22:00, Sa 10:00-14:00',
  'Fr-Mo 18:00-03:00; We off',
  'PH off; Tu-Sa 09:00-17:00',
  'Mo 10:00-12:00,13:00-18:00',
  'Mo-Su 23:00-24:00; Mo-Su 00:00-01:00',
  'Mo-Fr 16:00-18:00',
  'Sa 22:00-02:00',
  'Su 10:00-12:00',
];

const season = (id: string, from: string, to: string, extra: Partial<Season> = {}): Season => ({
  id,
  labels: { pl: id, en: id },
  from,
  to,
  categories: [],
  keywords: ['x'],
  ...extra,
});
const SEASONS = [
  season('advent', '2026-11-27', '2026-12-24', { keywords: ['świąteczn', 'jarmark'] }),
  season('nye', '2026-12-31', '2026-12-31', { categories: ['party'], keywords: [] }),
  season('summer', '2026-06-20', '2026-09-22'),
];

export const CELL_A = '891f1d48177ffff';
const CELL_B = '891f1d4817bffff';
const CELL_R8 = '881f1d4817fffff';
const cellA: AtlasCell = { cell: CELL_A, opens: 3, arrivals: 1, lastSeen: '2026-12-01' };
const cellB: AtlasCell = { cell: CELL_B, opens: 1, arrivals: 0, lastSeen: '2026-11-20' };
const STRENGTH: AtlasConfig['strength'] = { open: 0.35, arrival: 0.85, repeat: 0.12 };
const atlasFile = (cells: Json[], extra: Record<string, Json> = {}): Json => ({
  format: 'happow-atlas',
  version: 1,
  exportedAt: '2026-12-11',
  cells,
  ...extra,
});

const SUITES: Record<string, Suite> = {
  'openingHours.parseOpeningHours': {
    run: (v: string) => parseOpeningHours(v),
    args: [...HOURS, 'sunrise-sunset', ''].map((v) => [v]),
  },
  'openingHours.formatOpeningHours': {
    run: (v: string) => formatOpeningHours(week(v)),
    args: HOURS.map((v) => [v]),
  },
  'openingHours.openState': {
    run: (v: string, at: string, tz: string) => {
      const s = openState(week(v), d(at), tz);
      return s.open ? { open: true, closesAt: s.closesAt && iso(s.closesAt) } : { open: false };
    },
    args: [
      [HOURS[0]!, '2026-10-24T22:30:00Z', WAW],
      [HOURS[0]!, '2026-10-26T00:30:00Z', WAW],
      [HOURS[0]!, '2026-10-26T09:00:00Z', WAW],
      [HOURS[0]!, '2026-10-26T08:00:00Z', WAW],
      [HOURS[0]!, '2026-10-25T00:59:00Z', WAW],
      [HOURS[0]!, '2026-03-29T00:30:00Z', WAW],
      [HOURS[6]!, '2026-10-24T22:30:00Z', WAW],
      ['24/7', '2026-10-24T22:30:00Z', WAW],
      [HOURS[3]!, '2026-12-12T02:30:00Z', WAW],
      [HOURS[3]!, '2026-12-13T07:59:00Z', NY],
    ],
  },
  'openingHours.nextOpening': {
    run: (v: string, at: string, tz: string, days: number) => {
      const r = nextOpening(week(v), d(at), tz, days);
      return r && { start: iso(r.start), end: iso(r.end) };
    },
    args: [
      ['Mo-Fr 16:00-18:00', '2026-12-10T12:00:00Z', WAW, 7],
      ['Mo-Fr 16:00-18:00', '2026-12-11T18:00:00Z', WAW, 7],
      ['Sa 22:00-02:00', '2026-12-10T12:00:00Z', WAW, 7],
      ['Su 10:00-12:00', '2026-03-28T12:00:00Z', WAW, 7],
      ['Su 10:00-12:00', '2026-12-10T12:00:00Z', WAW, 2],
      ['Su 10:00-12:00', '2026-10-24T12:00:00Z', NY, 7],
    ],
  },
  'recurrence.isoWeekday': {
    run: (v: string) => isoWeekday(v),
    args: [['2026-11-07T19:30'], ['2026-11-09'], ['2027-01-03T08:00']],
  },
  'recurrence.lastRepeatDay': {
    run: (start: string, weeks: number) => lastRepeatDay(start, weeks),
    args: [
      ['2026-11-07T19:30', 12],
      ['2028-02-22', 1],
    ],
  },
  'recurrence.weeklyStarts': {
    run: (start: string, repeat: WeeklyRepeat, weeks: number) => weeklyStarts(start, repeat, weeks),
    args: [
      ['2026-11-07T19:30', { days: [2, 6], until: '2026-11-30' }, 12],
      ['2026-12-28T08:00', { days: [1, 4], until: '2027-06-30' }, 2],
      ['2026-03-26T02:30', { days: [7], until: '2026-04-30' }, 12],
    ],
  },
  'time.daysBounds': {
    run: (now: string, tz: string, days: number) => {
      const b = daysBounds(d(now), tz, days);
      return [iso(b.start), iso(b.end)];
    },
    args: [
      ['2026-12-10T22:30:00Z', WAW, 1],
      ['2026-12-10T23:30:00Z', WAW, 3],
      ['2026-03-28T12:00:00Z', WAW, 1],
      ['2026-11-01T03:00:00Z', NY, 1],
    ],
  },
  'time.afterDay': {
    run: (day: string, tz: string) => {
      const t = afterDay(day, tz);
      return t && iso(t);
    },
    args: [
      ['2026-12-31', WAW],
      ['2026-03-28', WAW],
      ['2026-10-24', WAW],
      ['2026-02-28', NY],
      ['2028-02-28', 'UTC'],
      ['31.12.2026', WAW],
    ],
  },
  'time.monthStarts': {
    run: (from: string, tz: string, months: number) => monthStarts(d(from), tz, months).map(iso),
    args: [
      ['2026-12-20T23:00:00Z', WAW, 3],
      ['2026-02-15T12:00:00Z', NY, 2],
    ],
  },
  'timeline.dayStarts': {
    run: (now: string, tz: string, days: number) => dayStarts(d(now), tz, days).map(iso),
    args: [
      ['2026-12-10T22:30:00Z', WAW, 3],
      ['2026-03-27T12:00:00Z', WAW, 3],
    ],
  },
  'timeline.snapTime': {
    run: (
      t: string,
      now: string,
      end: string,
      snapNowMin: number,
      stepMin: number,
      start?: string,
    ) => iso(snapTime(d(t), d(now), d(end), { snapNowMin, stepMin }, start ? d(start) : undefined)),
    args: [
      ['2026-12-10T12:07:00Z', '2026-12-10T12:00:00Z', '2026-12-11T00:00:00Z', 10, 15],
      ['2026-12-10T12:20:00Z', '2026-12-10T12:00:00Z', '2026-12-11T00:00:00Z', 10, 15],
      ['2026-12-10T12:22:30Z', '2026-12-10T12:00:00Z', '2026-12-11T00:00:00Z', 10, 15],
      ['2026-12-12T00:00:00Z', '2026-12-10T12:00:00Z', '2026-12-11T00:00:00Z', 10, 15],
      ['2026-12-09T00:00:00Z', '2026-12-10T12:00:00Z', '2026-12-11T00:00:00Z', 10, 15],
      [
        '2026-12-10T08:00:00Z',
        '2026-12-10T12:03:00Z',
        '2026-12-11T00:00:00Z',
        10,
        15,
        '2026-12-09T23:00:00Z',
      ],
    ],
  },
  'geo.distanceM': {
    run: (a: LatLng, b: LatLng) => distanceM(a, b),
    args: [
      [
        { lat: 50.0614, lng: 19.9366 },
        { lat: 50.0647, lng: 19.945 },
      ],
      [
        { lat: 52.2297, lng: 21.0122 },
        { lat: 50.0614, lng: 19.9366 },
      ],
      [
        { lat: 0, lng: 179.9 },
        { lat: 0, lng: -179.9 },
      ],
    ],
  },
  'geo.destination': {
    run: (o: LatLng, dist: number, deg: number) => destination(o, dist, deg),
    args: [
      [{ lat: 50.0614, lng: 19.9366 }, 1000, 0],
      [{ lat: 50.0614, lng: 19.9366 }, 2500, 135],
      [{ lat: 10, lng: 179.99 }, 5000, 90],
    ],
  },
  'geo.walkingMinutes': {
    run: (dist: number, speed: number) => walkingMinutes(dist, speed),
    args: [
      [10, 80],
      [1000, 80],
      [100, 80],
      [140, 80],
    ],
  },
  'geo.isInOutline': {
    run: (p: LatLng, outline: [number, number][]) => isInOutline(p, outline),
    args: [
      [
        { lat: 50.05, lng: 19.95 },
        [
          [19.9, 50.0],
          [20.0, 50.0],
          [20.0, 50.1],
          [19.9, 50.1],
        ],
      ],
      [
        { lat: 50.15, lng: 19.95 },
        [
          [19.9, 50.0],
          [20.0, 50.0],
          [20.0, 50.1],
          [19.9, 50.1],
        ],
      ],
      [
        { lat: 50.08, lng: 19.98 },
        [
          [19.9, 50.0],
          [20.0, 50.0],
          [19.95, 50.05],
          [20.0, 50.1],
          [19.9, 50.1],
        ],
      ],
    ],
  },
  'radius.snapRadius': {
    run: (r: number, min: number, max: number) => snapRadius(r, min, max),
    args: [
      [30, 100, 20000],
      [725, 100, 20000],
      [1130, 100, 20000],
      [4999, 100, 20000],
      [7500, 100, 20000],
      [25000, 100, 20000],
    ],
  },
  'radius.snapRadiusUp': {
    run: (r: number, min: number, max: number) => snapRadiusUp(r, min, max),
    args: [
      [30, 100, 20000],
      [701, 100, 20000],
      [1001, 100, 20000],
      [5001, 100, 20000],
      [25000, 100, 20000],
    ],
  },
  'density.bearing': {
    run: (a: LatLng, b: LatLng) => bearing(a, b),
    args: [
      [
        { lat: 50.0614, lng: 19.9366 },
        { lat: 50.07, lng: 19.9366 },
      ],
      [
        { lat: 50.0614, lng: 19.9366 },
        { lat: 50.05, lng: 19.92 },
      ],
    ],
  },
  'density.compassPoint': {
    run: (deg: number) => compassPoint(deg),
    args: [[0], [22.4], [22.5], [180], [337.5], [359], [-45], [720]],
  },
  'seasons.plainText': {
    run: (s: string) => plainText(s),
    args: [['Świąteczny Jarmark'], ['ŁÓDŹ łąka'], ['Café Noël']],
  },
  'seasons.seasonSpan': {
    run: (s: Season, tz: string) => {
      const span = seasonSpan(s, tz);
      return [iso(span.from), iso(span.to)];
    },
    args: [
      [SEASONS[0]!, WAW],
      [SEASONS[1]!, WAW],
      [SEASONS[2]!, NY],
    ],
  },
  'seasons.activeSeasons': {
    run: (seasons: Season[], now: string, tz: string) =>
      activeSeasons(seasons, d(now), tz).map((s) => s.id),
    args: [
      [SEASONS, '2026-12-10T12:00:00Z', WAW],
      [SEASONS, '2026-12-24T22:59:00Z', WAW],
      [SEASONS, '2026-12-24T23:00:00Z', WAW],
      [SEASONS, '2026-12-31T00:00:00Z', WAW],
      [SEASONS, '2026-07-01T12:00:00Z', NY],
    ],
  },
  'seasons.weekendWindow': {
    run: (now: string, tz: string) => {
      const w = weekendWindow(d(now), tz);
      return [iso(w.from), iso(w.to)];
    },
    args: [
      ['2026-12-09T12:00:00Z', WAW],
      ['2026-12-11T22:59:00Z', WAW],
      ['2026-12-12T09:30:00Z', WAW],
      ['2026-12-13T22:30:00Z', WAW],
      ['2026-03-27T12:00:00Z', WAW],
      ['2026-10-24T12:00:00Z', WAW],
      ['2026-12-12T03:00:00Z', NY],
    ],
  },
  'atlas.recordVisit': {
    run: (prev: AtlasCell | null, cell: string, kind: VisitKind, day: string) =>
      recordVisit(prev ?? undefined, cell, kind, day),
    args: [
      [null, CELL_A, 'open', '2026-12-11'],
      [null, CELL_A, 'arrival', '2026-12-11'],
      [{ ...cellA }, CELL_A, 'open', '2026-12-11'],
      [{ ...cellA }, CELL_A, 'arrival', '2026-11-01'],
    ],
  },
  'atlas.shouldRecordOpen': {
    run: (cell: string, accuracyM: number, session: string[], maxAccuracyM: number) =>
      shouldRecordOpen({ cell, accuracyM }, new Set(session), maxAccuracyM),
    args: [
      [CELL_A, 30, [], 100],
      [CELL_A, 100, [], 100],
      [CELL_A, 100.5, [], 100],
      [CELL_A, 10, [CELL_B, CELL_A], 100],
      [CELL_A, 10, [CELL_B], 100],
    ],
  },
  'atlas.isNewSession': {
    run: (hiddenAt: number | null, now: number, gapMin: number) =>
      isNewSession(hiddenAt, now, gapMin),
    args: [
      [null, 1_800_000_000_000, 30],
      [1_800_000_000_000, 1_800_001_799_999, 30],
      [1_800_000_000_000, 1_800_001_800_000, 30],
      [1_800_000_000_000, 1_800_009_000_000, 30],
    ],
  },
  'atlas.cellStrength': {
    run: (c: AtlasCell, s: AtlasConfig['strength']) => cellStrength(c, s),
    args: [
      [{ cell: CELL_A, opens: 0, arrivals: 0, lastSeen: '2026-12-11' }, STRENGTH],
      [{ cell: CELL_A, opens: 1, arrivals: 0, lastSeen: '2026-12-11' }, STRENGTH],
      [{ cell: CELL_A, opens: 5, arrivals: 0, lastSeen: '2026-12-11' }, STRENGTH],
      [{ cell: CELL_A, opens: 0, arrivals: 1, lastSeen: '2026-12-11' }, STRENGTH],
      [{ cell: CELL_A, opens: 7, arrivals: 2, lastSeen: '2026-12-11' }, STRENGTH],
      [{ cell: CELL_A, opens: 400, arrivals: 0, lastSeen: '2026-12-11' }, STRENGTH],
    ],
  },
  'atlas.cellBlobs': {
    run: (cell: string, count: number) => cellBlobs(cell, count),
    args: [
      [CELL_A, 3],
      [CELL_B, 1],
      [CELL_A, 0],
    ],
  },
  'atlas.exportAtlas': {
    run: (cells: AtlasCell[], day: string) => exportAtlas(cells, day),
    args: [
      [[{ ...cellA }, { ...cellB }], '2026-12-11'],
      [[], '2026-12-11'],
    ],
  },
  'atlas.parseAtlas': {
    run: (json: Json, resolution: number) => parseAtlas(json, resolution),
    args: [
      [atlasFile([{ ...cellB }, { ...cellA }]), 9],
      [
        atlasFile([{ ...cellA }, { cell: CELL_R8, opens: 1, arrivals: 0, lastSeen: '2026-12-02' }]),
        9,
      ],
      [atlasFile([{ ...cellA }]), 8],
      [atlasFile([{ ...cellA }], { note: 'extra keys are ignored' }), 9],
      [atlasFile([{ ...cellA, cell: '891F1D48177FFFF' }]), 9],
      [atlasFile([{ ...cellA, opens: -1 }]), 9],
      [atlasFile([{ ...cellA, opens: 1.5 }]), 9],
      [atlasFile([{ ...cellA, lastSeen: '1.12.2026' }]), 9],
      [atlasFile([], { exportedAt: '2026-12-11T10:00:00Z' }), 9],
      [atlasFile([], { version: 2 }), 9],
      [atlasFile([], { format: 'other' }), 9],
      [{}, 9],
      [null, 9],
    ],
  },
  'atlas.mergeAtlas': {
    run: (a: AtlasCell[], b: AtlasCell[]) => mergeAtlas(a, b),
    args: [
      [[{ ...cellA }], [{ ...cellB }]],
      [[{ ...cellA }], [{ cell: CELL_A, opens: 1, arrivals: 4, lastSeen: '2026-12-05' }]],
      [
        [{ ...cellA }, { ...cellB }],
        [{ ...cellA }, { ...cellB }],
      ],
      [[], [{ ...cellB }]],
    ],
  },
  'dice.reweigh': {
    run: (w: DiceWeights, category: string, signal: DiceSignal) => reweigh(w, category, signal),
    args: [
      [{}, 'music', 'reroll'],
      [{ music: 0.25 }, 'music', 'reroll'],
      [{ music: 4.5, art: 1 }, 'music', 'go'],
      [{ art: 2 }, 'music', 'open'],
    ],
  },
  'dice.topCategories': {
    run: (ids: string[], w: DiceWeights, n: number) => topCategories(ids, w, n),
    args: [
      [['music', 'art', 'food', 'sport'], { art: 2, food: 0.5 }, 2],
      [['music', 'art', 'food'], {}, 5],
    ],
  },
};

/** Every suite run on its inputs: the document `core.json` holds. */
export function buildCases(): {
  about: string;
  cases: Record<string, { args: Json[]; out: unknown }[]>;
} {
  const cases: Record<string, { args: Json[]; out: unknown }[]> = {};
  for (const [name, suite] of Object.entries(SUITES))
    cases[name] = suite.args.map((args) => ({
      args,
      out: (suite.run as (...a: Json[]) => unknown)(...args),
    }));
  return {
    about:
      'Inputs and the outputs packages/core gives for them. Made by `pnpm core:cases` from packages/core/test/cases/define.ts; the native apps run the same cases. Instants are ISO strings, points { lat, lng }.',
    cases,
  };
}

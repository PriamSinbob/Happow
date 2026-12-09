import { useState } from 'react';
import type { Inside } from '@happow/core';
import { config } from '../config';
import { useI18n } from '../i18n';
import type { MessageKey } from '../i18n/en';

/**
 * "Where inside a building": a drawing of the building with the floor marked, the side of the
 * stairs or lift and the flat number, all made in code from the numbers (no images).
 */

/** The most rows the drawing draws; a taller building is drawn to scale in this many. */
const MAX_ROWS = 12;
const ROW = 9;
const W = 56;

/** Whether an event says anything about where inside it is. */
export const hasInside = (i: Inside | null | undefined): i is Inside =>
  !!i && (i.floor != null || !!i.side || !!i.flat || !!i.note);

/**
 * The building as rows, ground at the bottom: how many rows to draw, which one is marked, and
 * how many of them are below ground.
 */
export function buildingRows(i: Inside): { rows: number; marked: number | null; below: number } {
  const floor = i.floor ?? null;
  const below = floor !== null && floor < 0 ? -floor : 0;
  const above = Math.max(i.floors ?? 0, floor !== null && floor >= 0 ? floor + 1 : 1);
  const total = above + below;
  const scale = total > MAX_ROWS ? MAX_ROWS / total : 1;
  // A basement keeps at least one row under the ground line, and the ground at least one above.
  const belowRows = below ? Math.max(1, Math.round(below * scale)) : 0;
  const rows = Math.max(belowRows + 1, Math.round(total * scale));
  const aboveRows = rows - belowRows;
  const marked =
    floor === null
      ? null
      : floor < 0
        ? Math.max(0, belowRows - 1 - Math.round((-floor - 1) * scale))
        : belowRows + Math.min(aboveRows - 1, Math.floor(floor * scale));
  return { rows, marked, below: belowRows };
}

/** The drawing: the building's floors, the stair or lift shaft in the middle, the spot marked. */
export function BuildingDrawing({ inside, size = 1 }: { inside: Inside; size?: number }) {
  const { t } = useI18n();
  const { rows, marked, below } = buildingRows(inside);
  const h = rows * ROW;
  const ground = (rows - below) * ROW;
  const shaftX = W / 2 - 4;
  const rowY = (r: number) => h - (r + 1) * ROW;
  const sideX =
    inside.side === 'left' ? shaftX - 10 : inside.side === 'right' ? shaftX + 18 : W / 2;
  return (
    <svg
      className="building"
      viewBox={`-2 -2 ${W + 4} ${h + 6}`}
      width={(W + 4) * size}
      height={(h + 6) * size}
      role="img"
      aria-label={insideText(inside, t)}
    >
      <rect x={0} y={0} width={W} height={h} rx={2} className="building__wall" />
      {Array.from({ length: rows - 1 }, (_, r) => (
        <line
          key={r}
          x1={0}
          x2={W}
          y1={(r + 1) * ROW}
          y2={(r + 1) * ROW}
          className="building__floor"
        />
      ))}
      <rect
        x={shaftX}
        y={0}
        width={8}
        height={h}
        className={`building__shaft${inside.from === 'lift' ? ' is-lift' : ''}`}
      />
      {marked !== null && (
        <>
          <rect x={0} y={rowY(marked)} width={W} height={ROW} className="building__marked" />
          {inside.side && (
            <circle cx={sideX} cy={rowY(marked) + ROW / 2} r={2.6} className="building__spot" />
          )}
        </>
      )}
      <line x1={-2} x2={W + 2} y1={ground} y2={ground} className="building__ground" />
    </svg>
  );
}

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

/** "Floor 7 · right of the lift · flat 72 · the yard": the parts that are known. */
export function insideText(i: Inside, t: T): string {
  const parts: string[] = [];
  if (i.floor != null)
    parts.push(i.floor === 0 ? t('inside.ground') : t('inside.floor', { n: i.floor }));
  if (i.side) parts.push(t(`inside.side.${i.side}.${i.from ?? 'stairs'}` as MessageKey));
  if (i.flat) parts.push(t('inside.flat', { n: i.flat }));
  if (i.note) parts.push(i.note);
  return parts.join(' · ');
}

/** The card's and detail's block: the drawing beside the line that says it. */
export function InsideBlock({ inside }: { inside: Inside | null | undefined }) {
  const { t } = useI18n();
  if (!hasInside(inside)) return null;
  return (
    <div className="inside">
      {inside.floor != null && <BuildingDrawing inside={inside} size={0.8} />}
      <p className="inside__text">{insideText(inside, t)}</p>
    </div>
  );
}

/** The add form's "where inside": strings while typing. */
export interface InsideForm {
  floor: string;
  floors: string;
  side: Inside['side'];
  from: Inside['from'];
  flat: string;
  note: string;
}

export const EMPTY_INSIDE: InsideForm = {
  floor: '',
  floors: '',
  side: null,
  from: null,
  flat: '',
  note: '',
};

const int = (s: string) => (/^-?\d+$/.test(s.trim()) ? Number(s.trim()) : null);

export const insideFormOf = (i: Inside | null | undefined): InsideForm => ({
  floor: i?.floor != null ? String(i.floor) : '',
  floors: i?.floors != null ? String(i.floors) : '',
  side: i?.side ?? null,
  from: i?.from ?? null,
  flat: i?.flat ?? '',
  note: i?.note ?? '',
});

/** What the form sends: null when nothing is filled in. */
export function insideOf(f: InsideForm): Inside | null {
  const i: Inside = {};
  const floor = int(f.floor);
  const floors = int(f.floors);
  if (floor !== null) i.floor = floor;
  if (floors !== null && floors > 0) i.floors = floors;
  if (f.side) i.side = f.side;
  if (f.side && f.from) i.from = f.from;
  if (f.flat.trim()) i.flat = f.flat.trim();
  if (f.note.trim()) i.note = f.note.trim();
  return Object.keys(i).length ? i : null;
}

/** A floor that is not a whole number in the configured range. */
export function insideInvalid(f: InsideForm): boolean {
  const { minFloor, maxFloor } = config.app.inside;
  const floor = int(f.floor);
  const floors = int(f.floors);
  return (
    (f.floor.trim() !== '' && (floor === null || floor < minFloor || floor > maxFloor)) ||
    (f.floors.trim() !== '' && (floors === null || floors < 1 || floors > maxFloor + 1))
  );
}

const SIDES = ['left', 'ahead', 'right'] as const;
const FROM = ['stairs', 'lift'] as const;

/** The form's fields, folded until opened or filled in. */
export function InsideFields({
  value,
  onChange,
}: {
  value: InsideForm;
  onChange: (v: InsideForm) => void;
}) {
  const { t } = useI18n();
  const { minFloor, maxFloor, flatMaxChars, noteMaxChars } = config.app.inside;
  const set = <K extends keyof InsideForm>(k: K, v: InsideForm[K]) =>
    onChange({ ...value, [k]: v });
  const filled = insideOf(value);
  const bad = insideInvalid(value);
  // Open once filled in (add again) or invalid; then the person's own toggling decides.
  const [open, setOpen] = useState(!!filled);
  return (
    <details
      className="field inside-fields"
      open={open || bad}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="field__label">{t('inside.title')}</summary>
      <div className="inside-fields__body">
        <div className="field-pair">
          <label className="field">
            <span className="field__label">{t('inside.field.floor')}</span>
            <input
              inputMode="numeric"
              value={value.floor}
              placeholder="0"
              aria-invalid={bad || undefined}
              onChange={(e) => set('floor', e.target.value.replace(/[^\d-]/g, '').slice(0, 4))}
            />
          </label>
          <label className="field">
            <span className="field__label">{t('inside.field.floors')}</span>
            <input
              inputMode="numeric"
              value={value.floors}
              aria-invalid={bad || undefined}
              onChange={(e) => set('floors', e.target.value.replace(/\D/g, '').slice(0, 3))}
            />
          </label>
        </div>
        {bad && (
          <span className="field__error">
            {t('inside.floorRange', { min: minFloor, max: maxFloor })}
          </span>
        )}
        <fieldset className="field">
          <legend className="field__label">{t('inside.field.side')}</legend>
          <div className="segmented segmented--3" role="radiogroup">
            {SIDES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={value.side === s}
                className={value.side === s ? 'is-active' : ''}
                onClick={() => set('side', value.side === s ? null : s)}
              >
                {t(`inside.sideShort.${s}`)}
              </button>
            ))}
          </div>
        </fieldset>
        {value.side && (
          <fieldset className="field">
            <legend className="field__label">{t('inside.field.from')}</legend>
            <div className="segmented segmented--2" role="radiogroup">
              {FROM.map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={(value.from ?? 'stairs') === f}
                  className={(value.from ?? 'stairs') === f ? 'is-active' : ''}
                  onClick={() => set('from', f)}
                >
                  {t(`inside.from.${f}`)}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        <div className="field-pair">
          <label className="field">
            <span className="field__label">{t('inside.field.flat')}</span>
            <input
              value={value.flat}
              maxLength={flatMaxChars}
              onChange={(e) => set('flat', e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field__label">{t('inside.field.note')}</span>
            <input
              value={value.note}
              maxLength={noteMaxChars}
              onChange={(e) => set('note', e.target.value)}
            />
          </label>
        </div>
        {filled && filled.floor != null && (
          <div className="inside inside--preview">
            <BuildingDrawing inside={filled} size={0.8} />
            <p className="inside__text">{insideText(filled, t)}</p>
          </div>
        )}
      </div>
    </details>
  );
}

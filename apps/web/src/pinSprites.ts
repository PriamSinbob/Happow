import type maplibregl from 'maplibre-gl';
import { RING_STEPS } from '@happow/core';
import { drawGlyph, GLYPH_IDS } from './glyphs';

/**
 * Pin sprites drawn in code: shapes go onto a canvas as alpha masks, become signed distance
 * fields (the TinySDF method), and are added with `sdf: true`. Colour is then a paint property
 * (`icon-color`), so day/night and presets never rebuild a sprite.
 */

const RATIO = 2;
/** SDF spread in device pixels; MapLibre reads the edge at alpha 192 (cutoff 0.25). */
const RADIUS = 8;
const CUTOFF = 0.25;
const BUFFER = RADIUS;

/** Logical sizes (CSS px) of the sprite artwork; icon-size scales from these. */
export const PIN_PX = 34;
const RING_PX = 44;
const GLYPH_PX = 18;
/** The selection ring: clear of the live pin's ring of time left. */
const SELECT_PX = 60;

type Draw = (c: CanvasRenderingContext2D) => void;

/** Category glyphs come from the shared set (glyphs.ts), so pins, cards and lists match. */
export { GLYPH_IDS };

/** Every sprite id the pin layers use. */
export function spriteIds(): string[] {
  return [
    'pin-disc',
    'pin-outline',
    'pin-outline-dashed',
    'pin-select',
    'ring-dotted',
    ...Array.from({ length: RING_STEPS }, (_, i) => `ring-${i + 1}`),
    ...GLYPH_IDS.map((g) => `glyph-${g}`),
    'pin-lock',
    'pin-star',
    'pin-seats',
  ];
}

/** The star on a followed artist's pin: Tabler star, as on the card. */
const STAR_PATH =
  'M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873z';
const STAR_PX = 13;

/** Last seats on a pin: Tabler ticket, as on the row and the card. */
const TICKET_PATH =
  'M4 8a2 2 0 0 0 2-2h12a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H6a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4zM10 6v12';
const TICKET_PX = 14;

/** The lock on a private event's pin: Tabler lock, as on the card. */
const LOCK_PATH =
  'M5 13a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2zM8 11v-4a4 4 0 1 1 8 0v4';
const LOCK_PX = 13;

/**
 * Where distances count from: two bare footprints mid-step, on a 24 grid, filled; drawn by the
 * map's own marker (MapView) at the person or the spot held on the map, never as a pin.
 */
export const FEET_PATH =
  'M7.2 22.8C9.18 22.49 9.42 20.83 8.84 19.1C8.39 17.85 7.7 17.35 7.86 16.11C7.98 14.27 6.41 13.31 4.94 13.64C3.18 14.02 2.79 15.7 3.35 17.34C3.93 19.07 4.54 20.39 4.83 21.56C5.11 22.73 6.01 22.99 7.2 22.8zM5.15 11.03a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0zM3.58 11.03a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0zM2.37 11.8a0.76 0.76 0 1 0 1.52 0a0.76 0.76 0 1 0 -1.52 0zM1.61 12.95a0.64 0.64 0 1 0 1.28 0a0.64 0.64 0 1 0 -1.28 0zM1.26 14.29a0.54 0.54 0 1 0 1.08 0a0.54 0.54 0 1 0 -1.08 0zM16.4 15.6C14.42 15.29 14.18 13.63 14.76 11.9C15.21 10.65 15.9 10.15 15.74 8.91C15.62 7.07 17.19 6.11 18.66 6.44C20.42 6.82 20.81 8.5 20.25 10.14C19.67 11.87 19.06 13.19 18.77 14.36C18.49 15.53 17.59 15.79 16.4 15.6zM15.95 3.83a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0zM18.22 3.83a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0zM19.71 4.6a0.76 0.76 0 1 0 1.52 0a0.76 0.76 0 1 0 -1.52 0zM20.71 5.75a0.64 0.64 0 1 0 1.28 0a0.64 0.64 0 1 0 -1.28 0zM21.26 7.09a0.54 0.54 0 1 0 1.08 0a0.54 0.54 0 1 0 -1.08 0z';

function sdfImage(size: number, draw: Draw) {
  const px = Math.ceil(size * RATIO) + 2 * BUFFER;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const c = canvas.getContext('2d')!;
  c.translate(BUFFER, BUFFER);
  c.scale(RATIO, RATIO);
  c.fillStyle = c.strokeStyle = '#000';
  c.lineCap = c.lineJoin = 'round';
  draw(c);
  const { data } = c.getImageData(0, 0, px, px);
  return { width: px, height: px, data: toSdf(data, px, px) };
}

/** Adds every pin sprite to a map (once per style; cheap: about 30 small images). */
export function addPinSprites(m: maplibregl.Map) {
  const add = (id: string, size: number, draw: Draw) => {
    if (!m.hasImage(id)) m.addImage(id, sdfImage(size, draw), { sdf: true, pixelRatio: RATIO });
  };
  const half = PIN_PX / 2;
  add('pin-disc', PIN_PX, (c) => {
    c.beginPath();
    c.arc(half, half, half - 1, 0, Math.PI * 2);
    c.fill();
  });
  const outline = (dashed: boolean) => (c: CanvasRenderingContext2D) => {
    c.lineWidth = 3;
    if (dashed) c.setLineDash([4, 3.5]);
    c.beginPath();
    c.arc(half, half, half - 2.5, 0, Math.PI * 2);
    c.stroke();
  };
  add('pin-outline', PIN_PX, outline(false));
  add('pin-lock', LOCK_PX, (c) => {
    c.scale(LOCK_PX / 24, LOCK_PX / 24);
    c.lineWidth = 2.6;
    c.stroke(new Path2D(LOCK_PATH));
  });
  add('pin-seats', TICKET_PX, (c) => {
    c.scale(TICKET_PX / 24, TICKET_PX / 24);
    c.lineWidth = 2.6;
    c.stroke(new Path2D(TICKET_PATH));
  });
  add('pin-star', STAR_PX, (c) => {
    c.scale(STAR_PX / 24, STAR_PX / 24);
    c.fill(new Path2D(STAR_PATH));
  });
  add('pin-outline-dashed', PIN_PX, outline(true));
  add('pin-select', SELECT_PX, (c) => {
    c.lineWidth = 3;
    c.beginPath();
    c.arc(SELECT_PX / 2, SELECT_PX / 2, SELECT_PX / 2 - 3, 0, Math.PI * 2);
    c.stroke();
  });
  const r = RING_PX / 2;
  const ring = (fraction: number, dotted: boolean) => (c: CanvasRenderingContext2D) => {
    c.lineWidth = 3.5;
    if (dotted) c.setLineDash([0.1, 5]);
    c.beginPath();
    const start = -Math.PI / 2;
    c.arc(r, r, r - 2.5, start, start + Math.PI * 2 * fraction);
    c.stroke();
  };
  for (let i = 1; i <= RING_STEPS; i++)
    // The smallest step keeps an 8 % stub until the event ends.
    add(`ring-${i}`, RING_PX, ring(Math.max(0.08, i / RING_STEPS), false));
  add('ring-dotted', RING_PX, ring(1, true));
  for (const id of GLYPH_IDS)
    add(`glyph-${id}`, GLYPH_PX, (c) => {
      c.scale(GLYPH_PX / 24, GLYPH_PX / 24);
      c.lineWidth = 2;
      drawGlyph(c, id);
    });
}

// TinySDF (ISC, Mapbox): squared Euclidean distance transform over the alpha channel.
const INF = 1e20;

function toSdf(rgba: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const n = w * h;
  const outer = new Float64Array(n);
  const inner = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3]! / 255;
    outer[i] = a === 1 ? 0 : a === 0 ? INF : Math.max(0, 0.5 - a) ** 2;
    inner[i] = a === 1 ? INF : a === 0 ? 0 : Math.max(0, a - 0.5) ** 2;
  }
  edt(outer, w, h);
  edt(inner, w, h);
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const d = Math.sqrt(outer[i]!) - Math.sqrt(inner[i]!);
    out[i * 4 + 3] = Math.round(255 - 255 * (d / RADIUS + CUTOFF));
  }
  return out;
}

function edt(grid: Float64Array, w: number, h: number) {
  const len = Math.max(w, h);
  const f = new Float64Array(len);
  const v = new Uint16Array(len);
  const z = new Float64Array(len + 1);
  for (let x = 0; x < w; x++) edt1d(grid, x, w, h, f, v, z);
  for (let y = 0; y < h; y++) edt1d(grid, y * w, 1, w, f, v, z);
}

function edt1d(
  grid: Float64Array,
  offset: number,
  stride: number,
  length: number,
  f: Float64Array,
  v: Uint16Array,
  z: Float64Array,
) {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  f[0] = grid[offset]!;
  for (let q = 1, k = 0, s = 0; q < length; q++) {
    f[q] = grid[offset + q * stride]!;
    const q2 = q * q;
    do {
      const r = v[k]!;
      s = (f[q]! - f[r]! + q2 - r * r) / (q - r) / 2;
    } while (s <= z[k]! && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (z[k + 1]! < q) k++;
    const r = v[k]!;
    grid[offset + q * stride] = f[r]! + (q - r) * (q - r);
  }
}

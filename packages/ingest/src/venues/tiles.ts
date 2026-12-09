import { isInBbox, isInOutline, type LatLng, type Region } from '@happow/core';

/** A bbox piece of a region, read in one Overpass query. */
export interface Tile {
  west: number;
  south: number;
  east: number;
  north: number;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** The bbox cut into `deg`-sized squares, row by row from the south-west (the last ones smaller). */
export function bboxTiles(bbox: Tile, deg: number): Tile[] {
  const tiles: Tile[] = [];
  for (let south = bbox.south; south < bbox.north; south = round(south + deg))
    for (let west = bbox.west; west < bbox.east; west = round(west + deg))
      tiles.push({
        west,
        south,
        east: Math.min(round(west + deg), bbox.east),
        north: Math.min(round(south + deg), bbox.north),
      });
  return tiles;
}

/** A point belongs to one tile only: the west and south edges count, the east and north do not. */
export function inTile(p: LatLng, t: Tile): boolean {
  return p.lng >= t.west && p.lng < t.east && p.lat >= t.south && p.lat < t.north;
}

type Pt = readonly [number, number];

function crosses(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const side = (p: Pt, q: Pt, r: Pt) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

/** Whether any of the tile lies inside the region's outline (the whole tile without one). */
export function tileTouchesOutline(t: Tile, region: Pick<Region, 'outline'>): boolean {
  const outline = region.outline;
  if (!outline) return true;
  const corners: Pt[] = [
    [t.west, t.south],
    [t.east, t.south],
    [t.east, t.north],
    [t.west, t.north],
  ];
  if (corners.some(([lng, lat]) => isInOutline({ lat, lng }, outline))) return true;
  if (outline.some(([lng, lat]) => isInBbox({ lat, lng }, t))) return true;
  return outline.some((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    return corners.some((c, j) => crosses(a, b, c, corners[(j + 1) % 4]!));
  });
}

/** Whether the tile lies wholly inside one of these bboxes (another region reads it itself). */
export function tileCoveredBy(t: Tile, boxes: readonly Tile[]): boolean {
  return boxes.some(
    (b) => t.west >= b.west && t.east <= b.east && t.south >= b.south && t.north <= b.north,
  );
}

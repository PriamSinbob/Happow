import {
  parseOpeningHours,
  placeKindTag,
  rateLimitIntervalMs,
  regionAt,
  type HappowConfig,
  type Region,
  type Source,
} from '@happow/core';
import { HttpClient } from '../http.js';
import { overpass, OverpassError } from '../overpass.js';
import { robotsGate } from '../robots.js';
import type { Geocoder } from '@happow/extract';
import type { EventStore } from '../store.js';
import { linkVenues, parseOsmVenues, venueQuery, type OsmVenue } from './osm.js';
import { probeSite } from './probe.js';
import { bboxTiles, inTile, tileCoveredBy, tileTouchesOutline } from './tiles.js';

/**
 * Scheduled jobs that keep venues and the website check up to date. They are sources
 * in config/sources.json like any other, so the Worker's cron and `source_runs` schedule them,
 * but they write venues and candidates, not events.
 */

export interface JobContext {
  source: Source;
  region: Region;
  config: HappowConfig;
  now: Date;
  /** Null for a dry run: fetch and report, write nothing. */
  store: EventStore | null;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log: (msg: string) => void;
  /** For places a job reads without coordinates (account feeds). */
  geocoder?: Geocoder | null;
}

export type JobStats = Record<string, number | string>;
export type VenueJob = (ctx: JobContext) => Promise<JobStats>;

/** OSM venues in the region's bbox, then links from the venues events use. */
export const osmVenuesJob: VenueJob = async (ctx) => {
  const { osm, venues: cfg } = ctx.config.app;
  const elements = await overpass(venueQuery(cfg.osmTags, ctx.region.bbox), {
    urls: osm.overpassUrls,
    userAgent: osm.userAgent,
    fetch: ctx.fetch,
  });
  const osmVenues = parseOsmVenues(elements, cfg.osmTags);
  const stats: JobStats = {
    osmVenues: osmVenues.length,
    withWebsite: osmVenues.filter((v) => v.website).length,
  };
  if (!ctx.store) return stats;
  const db = ctx.store.venues();
  await db.upsertOsmVenues(ctx.region.id, osmVenues);
  const links = linkVenues(await db.eventVenues(ctx.region.id), osmVenues, cfg.link);
  stats.linked = links.length;
  stats.moved = await db.applyLinks(links);
  return stats;
};

/**
 * Places to go to while they are open (restaurants, pubs, galleries: `places.kinds`), from OSM in
 * the region's bbox. Separate from the venues above, which the website check walks through.
 */
export const osmPlacesJob: VenueJob = async (ctx) => {
  const { osm, places: cfg } = ctx.config.app;
  const tags = placeTags(cfg.kinds);
  const elements = await overpass(venueQuery(tags, ctx.region.bbox), {
    urls: osm.overpassUrls,
    userAgent: osm.userAgent,
    fetch: ctx.fetch,
  });
  const places = readPlaces(elements, tags, cfg.kinds);
  const stats: JobStats = {
    places: places.length,
    withHours: places.filter((p) => parseOpeningHours(p.openingHours)).length,
  };
  if (!ctx.store) return stats;
  const { removed, kept } = await ctx.store.venues().replacePlaces(ctx.region.id, places);
  stats.removed = removed;
  if (kept) ctx.log('  far fewer places than stored: nothing removed this run');
  return stats;
};

type PlaceKinds = HappowConfig['app']['places']['kinds'];

/** `places.kinds` as Overpass tags: key → values. */
function placeTags(kinds: PlaceKinds): Record<string, string[]> {
  const tags: Record<string, string[]> = {};
  for (const tag of kinds.flatMap((k) => [k.tag, ...k.alsoTags])) {
    const [key, value] = tag.split('=') as [string, string];
    (tags[key] ??= []).push(value);
  }
  return tags;
}

function readPlaces(
  elements: Parameters<typeof parseOsmVenues>[0],
  tags: Record<string, string[]>,
  kinds: PlaceKinds,
): OsmVenue[] {
  // A bar is stored as the pub it is read as.
  return parseOsmVenues(elements, tags).map((p) => ({
    ...p,
    kind: placeKindTag(kinds, p.kind) ?? p.kind,
  }));
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && v >= 0 ? v : fallback);

/**
 * The same places for a region too big for one query (the whole country), in bbox tiles of
 * `options.tileDeg`: at most `maxTilesPerRun` a run, one at a time with `pauseMs` between them,
 * under Overpass's usage policy, each kept inside the region's country (`countryCode`). A busy
 * server (429, timeout) is asked again after `backoffMs`, doubling, up to `retries` times. The
 * next run starts where this one stopped (`nextTile` in the run's stats). Tiles wholly inside
 * another region's bbox are skipped, and places another region holds are left to it.
 */
export const osmPlacesTilesJob: VenueJob = async (ctx) => {
  const { osm, places: cfg } = ctx.config.app;
  const o = ctx.source.options;
  const tileDeg = num(o.tileDeg, 0.5) || 0.5;
  const maxTiles = Math.max(1, Math.floor(num(o.maxTilesPerRun, 1)));
  const pauseMs = num(o.pauseMs, 10_000);
  const retries = Math.floor(num(o.retries, 2));
  const backoffMs = num(o.backoffMs, 60_000);
  const timeoutSec = num(o.timeoutSec, 90);
  const sleep = ctx.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  const others = ctx.config.regions.filter((r) => r.id !== ctx.region.id).map((r) => r.bbox);
  const tiles = bboxTiles(ctx.region.bbox, tileDeg).filter(
    (t) => tileTouchesOutline(t, ctx.region) && !tileCoveredBy(t, others),
  );
  if (!tiles.length) return { tiles: 0, tilesTotal: 0 };
  const last = ctx.store ? await ctx.store.lastStats(ctx.source.id, ctx.region.id) : null;
  const start = Number.isInteger(last?.nextTile) ? (last!.nextTile as number) % tiles.length : 0;
  const tags = placeTags(cfg.kinds);
  const stats = {
    tiles: 0,
    tilesTotal: tiles.length,
    places: 0,
    withHours: 0,
    removed: 0,
    kept: 0,
  };
  let next = start;
  let stopped: string | null = null;

  for (let i = 0; i < Math.min(maxTiles, tiles.length); i++) {
    const tile = tiles[next]!;
    if (i > 0) await sleep(pauseMs);
    const query = venueQuery(tags, tile, { timeoutSec, countryCode: ctx.region.countryCode });
    let elements: Parameters<typeof parseOsmVenues>[0] | null = null;
    for (let attempt = 0; ; attempt++) {
      try {
        elements = await overpass(query, {
          urls: osm.overpassUrls,
          userAgent: osm.userAgent,
          fetch: ctx.fetch,
          timeoutMs: (timeoutSec + 30) * 1000,
        });
        break;
      } catch (err) {
        const busy = err instanceof OverpassError && err.retryable;
        if (!busy || attempt >= retries) {
          // Tiles done so far are kept; the next run starts again at this one.
          if (!stats.tiles) throw err;
          stopped = (err as Error).message;
          break;
        }
        ctx.log(`  tile ${next}: Overpass busy, waiting`);
        await sleep(backoffMs * 2 ** attempt);
      }
    }
    if (!elements) break;
    // One tile per place; places inside another region are that region's.
    const places = readPlaces(elements, tags, cfg.kinds).filter(
      (p) => inTile(p.point, tile) && regionAt(ctx.config, p.point)?.id === ctx.region.id,
    );
    stats.tiles++;
    stats.places += places.length;
    stats.withHours += places.filter((p) => parseOpeningHours(p.openingHours)).length;
    if (ctx.store) {
      const { removed, kept } = await ctx.store.venues().replacePlaces(ctx.region.id, places, tile);
      stats.removed += removed;
      if (kept) stats.kept++;
    }
    next = (next + 1) % tiles.length;
  }
  return { ...stats, nextTile: next, ...(stopped && { stopped }) };
};

/** Up to `probe.perRun` venue websites, never checked first, then the oldest checks. */
export const venueProbeJob: VenueJob = async (ctx) => {
  if (!ctx.store) return { skipped: 'dry run: the check reads its list from the database' };
  const { ingest, venues: cfg } = ctx.config.app;
  const db = ctx.store.venues();
  const http = new HttpClient({
    userAgent: ingest.userAgent,
    minIntervalMs: ctx.source.rateLimit ? rateLimitIntervalMs(ctx.source.rateLimit) : 0,
    retries: 1,
    fetch: ctx.fetch,
    sleep: ctx.sleep,
  });
  const allowed = robotsGate(http, ingest.userAgent);
  const horizonDays =
    typeof ctx.source.options.horizonDays === 'number' ? ctx.source.options.horizonDays : 60;
  const sites = await db.sitesToCheck(ctx.region.id, cfg.probe.perRun, cfg.probe.recheckDays);
  const stats = { checked: 0, found: 0, none: 0, blocked: 0, errors: 0, candidates: 0 };
  for (const site of sites) {
    const result = await probeSite(site.website, {
      http,
      allowed,
      timeZone: ctx.region.timezone,
      now: ctx.now,
      horizonDays,
      eventsPageWords: cfg.probe.eventsPageWords,
    });
    stats.checked++;
    if (result.status === 'error') stats.errors++;
    else stats[result.status]++;
    stats.candidates += await db.saveProbe(ctx.region.id, site, result);
    if (result.candidates.length)
      ctx.log(`  ${site.name}: ${result.candidates.map((c) => `${c.kind} ${c.count}`).join(', ')}`);
  }
  return stats;
};

/** Jobs by the `adapter` name used in config/sources.json. */
export const venueJobs: Record<string, VenueJob> = {
  'osm-venues': osmVenuesJob,
  'osm-places': osmPlacesJob,
  'osm-places-tiles': osmPlacesTilesJob,
  'venue-probe': venueProbeJob,
};

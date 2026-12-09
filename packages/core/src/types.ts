import type { z } from 'zod';
import type { Performer } from './performers.js';
import type {
  appConfigSchema,
  categorySchema,
  entitlementsSchema,
  entrySchema,
  insideSchema,
  languageSchema,
  mapConfigSchema,
  planIdSchema,
  plansConfigSchema,
  regionSchema,
  rulesSchema,
  seasonSchema,
  seedFileSchema,
  sourceSchema,
  themeConfigSchema,
  themePresetSchema,
  themeTokensSchema,
  timeWindowSchema,
  trustSchema,
} from './schemas.js';

export type Language = z.infer<typeof languageSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Region = z.infer<typeof regionSchema>;
export type AppConfig = z.infer<typeof appConfigSchema>;
export type MapConfig = z.infer<typeof mapConfigSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Trust = z.infer<typeof trustSchema>;
export type EventRules = z.infer<typeof rulesSchema>;
export type EntryType = z.infer<typeof entrySchema>;
export type Inside = z.infer<typeof insideSchema>;
export type SeedFile = z.infer<typeof seedFileSchema>;
export type TimeWindow = z.infer<typeof timeWindowSchema>;
export type ThemeConfig = z.infer<typeof themeConfigSchema>;
export type ThemePreset = z.infer<typeof themePresetSchema>;
export type ThemeTokens = z.infer<typeof themeTokensSchema>;
export type ThemeName = 'day' | 'night';
export type PlanId = z.infer<typeof planIdSchema>;
export type Entitlements = z.infer<typeof entitlementsSchema>;
export type PlansConfig = z.infer<typeof plansConfigSchema>;

export interface LatLng {
  lat: number;
  lng: number;
}

export type EventStatus = 'scheduled' | 'cancelled' | 'postponed';

/** Normalized event, mirroring the `events` table (schema.org/Event-shaped). */
export interface HappowEvent {
  id: string;
  title: string;
  description: string | null;
  categoryIds: string[];
  startAt: string; // ISO 8601
  endAt: string; // ISO 8601; estimated from the category default when the source gives none
  endEstimated: boolean;
  timezone: string;
  venue: { id: string; name: string; address: string | null; website?: string | null } | null;
  point: LatLng;
  h3r9: string;
  /** H3 cell at `h3.densityResolution`, used to count events for hotspots and chevrons. */
  densityCell?: string;
  priceMin: number | null;
  priceMax: number | null;
  currency: string | null;
  isFree: boolean;
  rules: EventRules;
  /** Where inside the building (floor, side, flat, note); null or absent = not said. */
  inside?: Inside | null;
  /** Fixed or open entry; null = the source did not say, the category default applies. */
  entry: EntryType | null;
  /** Fixed entry: minutes late that still count as on time; null = the category default. */
  graceMin: number | null;
  /** Youngest age let in: 0 = explicitly all ages, 18 = 18+; null = unknown. */
  ageMin: number | null;
  /** Explicitly meant for children or families; null = not said. */
  family: boolean | null;
  officialUrl: string | null;
  ticketUrl: string | null;
  imageUrl: string | null;
  status: EventStatus;
  trust: Trust;
  confidence: number;
  lastSeenAt: string;
  /** The source whose listing fills the primary fields, and that listing's page. */
  sourceId?: string | null;
  sourceUrl?: string | null;
  /** False for community submissions no moderator has checked yet. */
  verified?: boolean;
  /** Open community reports that the event is off or changed, not yet confirmed by a moderator. */
  flag?: EventFlag | null;
  /** Who performs; the area snapshot carries at most 5 names, without ids. */
  performers?: Performer[];
}

/** Report reasons that say an event is off or changed; shown to everyone as a warning. */
export const FLAG_REASONS = ['cancelled', 'venue_closed', 'weather', 'moved'] as const;
export type FlagReason = (typeof FLAG_REASONS)[number];

/** Set by ingestion, not people: a source that lists everything stopped listing the event. */
export const SOURCE_MISSING = 'source_missing';
export type EventFlagReason = FlagReason | typeof SOURCE_MISSING;

export interface EventFlag {
  reason: EventFlagReason;
  /** Devices with an open report of this kind (0 for source_missing). */
  count: number;
  /** Latest report, ISO 8601. */
  at: string;
}

/** An event plus its distance from the query point. */
export interface NearbyEvent extends HappowEvent {
  distanceM: number;
}

export type PriceFilter = 'any' | 'free' | 'paid';

export interface EventFilters {
  /** Category ids; empty means every category. */
  categories: string[];
  /** Category ids to hide: an event is left out only when all of its categories are hidden. */
  excluded: string[];
  price: PriceFilter;
}

export interface EventQuery extends Partial<EventFilters> {
  center: LatLng;
  radiusM: number;
  from: Date;
  to: Date;
  /** A multi-day time window (later, future): read from that window's longer area snapshot. */
  range?: string;
  /**
   * One step of the future window (a month; the last is everything later): read from that step's
   * own snapshot, so a busy year is never cut at the snapshot's size.
   */
  step?: number;
}

/** Events of one density cell (H3, coarser than event cells) that match the active filters. */
export interface DensityCluster {
  cell: string;
  /** Centroid of the cell's matching events. */
  center: LatLng;
  count: number;
  /** Events beyond the user's radius, and the nearest of them. */
  outsideCount: number;
  nearestOutside: { point: LatLng; distanceM: number } | null;
  /** Most common venue name in the cell, to name the spot ("Rynek"). */
  topVenue: string | null;
}

export interface DensityQuery extends EventQuery {
  /** Clusters are searched this far around `center`; `radiusM` is the user's own circle. */
  searchRadiusM: number;
}

export type Season = z.infer<typeof seasonSchema>;

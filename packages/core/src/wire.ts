import type { EntryType, LatLng } from './types.js';

/**
 * What /api answers with, where the server and the app both name the shape. One definition for
 * both, so a change on one side fails the other's typecheck. A native app or an embedded widget
 * reads the same contract.
 */

/**
 * The API's contract version, sent as `x-happow-api` on every answer. It changes only for a
 * change an installed app could not read; adding fields or endpoints never changes it.
 */
export const API_VERSION = 1;

/**
 * How an app names itself on every request: `x-happow-client: android/1.4.0` (or `ios/…`,
 * `web/…`). The server answers 426 client_outdated to builds below the configured minimum.
 */
export const CLIENT_HEADER = 'x-happow-client';

/** Every `error` code an /api response can carry. */
export const API_ERROR_CODES = [
  'invalid_input',
  'invalid_json',
  'unsafe_url',
  'page_unavailable',
  'outside_region',
  'rate_limited',
  'not_configured',
  'unauthorized',
  'forbidden',
  'unknown_event',
  'already_reviewed',
  'not_found',
  'quota_exceeded',
  'photo_unavailable',
  'photo_too_large',
  'too_many_feeds',
  'feed_stopped',
  'account_required',
  'auth_failed',
  'email_failed',
  'name_required',
  'blocked',
  'too_many_invitations',
  'too_many_groups',
  'too_many_contacts',
  'too_many_members',
  'too_many_deals',
  'too_many_chains',
  'not_tonight',
  'no_helpers',
  'already_claimed',
  'own_item',
  'reminder_refused',
  /** This app build is older than `native.<platform>.minVersion`: it should ask to update. */
  'client_outdated',
  /** The account waits for its code: only invitations and its own profile work until then. */
  'activation_required',
  /** Without an account a place is added only from a photo: its pass is missing, expired or used. */
  'photo_required',
  /** A closed-for-good report sent from too far from the place: `withinM`, `distanceM`. */
  'too_far',
  'server_error',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** "I'm going" and co-presence: what a device can say about an event. */
export const ATTENDANCE_SIGNALS = ['going', 'looking', 'onway', 'here'] as const;
export type AttendanceSignal = (typeof ATTENDANCE_SIGNALS)[number];

/** What the card shows of an event's attendance (POST /api/attendance, /api/attendance/set). */
export interface AttendanceView {
  /** Bucketed (5, 10, 25 …); null = don't show (below the threshold, or a sensitive category). */
  counts: Record<AttendanceSignal, number | null>;
  /** This device's own signals. */
  mine: Record<AttendanceSignal, boolean>;
  /** People who came through this device's links and are going; null where counts are off. */
  fromMyLinks: number | null;
}

/** One prefill for the add-event form (POST /api/autofill, /api/autofill/photo). */
export interface Prefill {
  title: string;
  categoryIds: string[];
  /** "2026-10-24T19:00" in the region's time zone, as <input type="datetime-local"> takes it. */
  start: string | null;
  end: string | null;
  venueName: string | null;
  address: string | null;
  point: LatLng | null;
  isFree: boolean | null;
  priceMin: number | null;
  currency: string | null;
  /** None for a poster photo. */
  url: string | null;
  ticketUrl: string | null;
  ageMin: number | null;
  family: boolean | null;
  entry: EntryType | null;
  /** Names as printed, one per line in the form. */
  performers: string[];
}

/** Someone on your help list (GET /api/help, PLAN.md step 12). */
export interface HelpPersonRow {
  id: string;
  name: string | null;
}

/** Your help photo's times (GET/POST /api/help/photo); the image is fetched on its own. */
export interface HelpPhotoRow {
  takenAt: string;
  keptUntil: string;
}

/**
 * A help photo you may see now (GET /api/help/watch `photos`): from someone who has you on their
 * help list, while their alert is on and `help.photo.afterEndHours` after it. The image is
 * `GET /api/help/photo/:id`.
 */
export interface HelpPhotoShownRow {
  id: string;
  name: string | null;
  takenAt: string;
  until: string;
}

/** An alert on now from someone who has you on their help list (GET /api/help/watch). */
export interface HelpAlertRow {
  id: string;
  name: string | null;
  startedAt: string;
  endsAt: string;
  /** Null until the phone sent a location. */
  lat: number | null;
  lng: number | null;
  locatedAt: string | null;
}

/** Seats left tonight at an event (GET /api/seats, PLAN.md step 11); only while seats > 0. */
export interface SeatRow {
  eventId: string;
  seats: number;
  /** The door price tonight; null when not given. */
  doorPrice: number | null;
  currency: string | null;
}

/** One stop of a chain (GET /api/chains/:id, PLAN.md step 10), in the chain's order. */
export type ChainStopRow =
  | {
      type: 'event';
      id: string;
      title: string;
      startAt: string;
      endAt: string;
      venue: string | null;
      cancelled: boolean;
      lat: number;
      lng: number;
    }
  | {
      type: 'place';
      id: string;
      title: string;
      /** The matching OSM tag, as in PlaceRow. */
      kind: string;
      openingHours: string | null;
      lat: number;
      lng: number;
    };

export interface ChainRow {
  id: number;
  name: string;
  stops: ChainStopRow[];
}

/** A chain in a list (GET /api/chains?event=, GET /api/me/chains): `stops` is how many. */
export interface ChainSummaryRow {
  id: number;
  name: string;
  stops: number;
}

/** A deal on a place (GET /api/places/deals, PLAN.md step 7); `hours` in opening_hours syntax. */
export interface DealRow {
  id: number;
  placeId: string;
  label: string;
  hours: string;
}

/** A deal in the moderators' look at the last week (GET /api/moderation → `deals`). */
export interface RecentDealRow extends DealRow {
  placeName: string;
  /** When it was added, ISO 8601. */
  at: string;
}

/** A place whose opening hours are unknown (GET /api/places/unknown). */
export interface UnknownPlaceRow {
  id: string;
  name: string;
  kind: string;
  lat: number;
  lng: number;
  address: string | null;
  website: string | null;
}

/** The fields of the add-place form that a photo can fill, in the order their marks are numbered. */
export const PLACE_PHOTO_FIELDS = ['name', 'kind', 'hours', 'address', 'website'] as const;
export type PlacePhotoField = (typeof PLACE_PHOTO_FIELDS)[number];

/** Where in the photo a field was read: fractions (0–1) of its width and height. */
export interface PhotoMark {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The add-place form filled from one photo of a door (POST /api/places/photo). */
export interface PlacePrefill {
  name: string | null;
  /** One of `places.kinds[].tag` (never one of its `alsoTags`). */
  kind: string | null;
  /** `opening_hours` that `parseOpeningHours` reads, with at least one open day. */
  openingHours: string | null;
  /** Street and house number as printed; the number alone when only it is visible. */
  address: string | null;
  website: string | null;
  /** The part of the photo each filled field came from, where the reader could tell. */
  marks: Partial<Record<PlacePhotoField, PhotoMark>>;
}

/** POST /api/places/photo → the prefill, and the pass that lets the device add without an account. */
export interface PlacePhotoResult {
  /** Null: the photo shows no place (no pass then). */
  place: PlacePrefill | null;
  /** Send as `photoPass` with POST /api/places or /api/places/change; null with no place. */
  pass: string | null;
}

/** A search hit (GET /api/search) or a followed performer's date (POST /api/follows/match). */
export interface EventHit {
  id: string;
  title: string;
  categoryIds: string[];
  startAt: string;
  endAt: string;
  timezone: string;
  venueName: string | null;
  point: LatLng;
  distanceM: number | null;
  isFree: boolean;
  status: string;
  performers: string[];
  matchedPerformer: string | null;
  /** Search only: how it matched. */
  match?: 'performer' | 'performer_similar' | 'title';
  matchedNorm?: string;
  matchedExternalId?: string | null;
}

/** A Ticketmaster date outside the region: shown in the list with its city, not on the map. */
export interface NationwideDate {
  id: string;
  attractionId: string;
  performer: string;
  title: string;
  startAt: string | null;
  localDate: string | null;
  city: string | null;
  venueName: string | null;
  url: string | null;
  point: LatLng | null;
}

/** A Supabase Auth session as /api hands it out (POST /api/auth/pending). */
export interface SessionTokens {
  access_token: string;
  refresh_token: string;
  /** Seconds the access token lasts. */
  expires_in: number;
}

/** POST /api/auth/pending: the waiting account's session, and the email it waits for. */
export interface PendingSession {
  session: SessionTokens;
  email: string;
}

/** An organiser's post on an event (GET /api/events/:id/posts, POST /api/events/updates). */
export interface EventPost {
  id: string;
  kind: 'schedule' | 'important' | 'info';
  body: string;
  /** A schedule post's change, in the database's column names. */
  change: { start_at?: string; end_at?: string; status?: string } | null;
  createdAt: string;
}

/** One event's news (POST /api/events/updates): events with none are left out of the answer. */
export interface EventUpdates {
  id: string;
  title: string;
  status: string;
  /** The organiser's newest post, and the last change of time or status made by hand. */
  lastPostAt: string | null;
  changedAt: string | null;
  /** The newest posts, newest first (`organiser.updatesPosts` of them). */
  posts: EventPost[];
}

/** A place the account added or changed, newest first (GET /api/me/places, the hosting face). */
export interface MyPlace {
  id: string;
  name: string;
  /** The place's OSM kind (amenity value). */
  kind: string;
  address: string | null;
  lat: number;
  lng: number;
  /** True when this account added the place. */
  added: boolean;
  /** Its last action there (place_log): add, change, open, closed, report… */
  action: string;
  at: string;
}

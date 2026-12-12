import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  areaKey,
  circleBounds,
  clampToEdge,
  distanceM,
  isRunning,
  veilBox,
  type LatLng,
  type NearbyEvent,
} from '@happow/core';
import { addVeil, drawVeil, moveVeil, paintVeil, uploadVeil, type LitCell } from '../atlas/veil';
import { config, region } from '../config';
import type { Guidance } from '../hooks/useGuidance';
import { useI18n } from '../i18n';
import { useMapTheme } from '../mapTheme';
import {
  addPinLayers,
  applyPinPaint,
  PIN_HIT_LAYERS,
  PIN_SOURCE,
  pinPaint,
  PLACE_HIT_LAYERS,
  PLACE_SOURCE,
} from '../pinLayers';
import type { OpenPlace, UnknownPlace } from '../places';
import { clusterCell, pinFeatures, splitZoom, type PinMode } from '../pins';
import { FEET_PATH } from '../pinSprites';
import {
  addDragRing,
  addReachCircle,
  DRAG_LAYER,
  dragRingColour,
  RADIUS_SOURCE,
  radiusFeature,
  showDragRing,
} from '../reachCircle';
import { useTheme } from '../theme';

interface Props {
  center: LatLng;
  radiusM: number;
  /**
   * Events in reach, then the ones beyond it nearest first: all are pins; off screen, the nearest
   * `density.maxEdgeDots` show as edge dots.
   */
  events: NearbyEvent[];
  /** The time pins are drawn for: now, or the time picked on the line. */
  now: Date;
  pinMode: PinMode;
  /** Events with an update not seen yet: their pins carry the red "!". */
  unread?: ReadonlySet<string>;
  /** Looking back (pinMode 'past'): the events you went to, drawn solid. */
  went?: ReadonlySet<string>;
  /** Events with last seats left tonight: the ticket badge (PLAN.md step 11). */
  seats?: ReadonlySet<string>;
  /** Help alerts of people who have you on their list: blinking dots (PLAN.md step 12). */
  helpDots?: readonly { id: string; name: string | null; lat: number; lng: number }[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Open places (restaurants, pubs, galleries), drawn under the events from `places.minZoom` in. */
  places: OpenPlace[];
  /** Places whose hours are unknown, hollow, from `places.unknownMinZoom` in. */
  unknownPlaces?: UnknownSpot[];
  selectedPlaceId: string | null;
  onSelectOpenPlace: (id: string) => void;
  /** Tapped a pin that holds several events at one place (cinema screenings, a festival stage). */
  onSelectPlace: (ids: string[]) => void;
  /** Pixels covered at the bottom (time line, cards), kept clear when fitting and for edge dots. */
  bottomInset: number;
  /** Incremented by the locate button: fit the view to the reach again even after panning. */
  recenter: number;
  /** A search result picked from the list: the map flies there once per `seq`. */
  flyTo?: { point: LatLng; seq: number } | null;
  /**
   * A list row picked: once per `seq`, the map makes sure this spot shows above the card, zooming
   * out when it is outside the view.
   */
  focus?: { point: LatLng; seq: number } | null;
  hidden?: boolean;
  hotspot: Guidance['hotspot'];
  onHotspot: () => void;
  /** While the reach rail is dragged: the radius under the finger, so the map zooms with it. */
  previewRadiusM: number | null;
  /** Pinched out well past the rail's last stop: city mode. */
  onCity: () => void;
  /** The reach is pinned to a point on the map ("plan from here"), not following the user. */
  pinned: boolean;
  /** The person's position is known: the footprints stand at `center` (or at the pinned spot). */
  located: boolean;
  /** Keep the region's own `defaultZoom` (a country-wide region before a position is known). */
  coarse?: boolean;
  /** Long-press on the map: plan from that spot. */
  onSetPoint: (point: LatLng) => void;
  /** The local atlas: lit cells, null until loaded (the veil then lights the reach only). */
  lit: readonly LitCell[] | null;
  cellRadiusM: number;
}

interface EdgeDot {
  id: string;
  x: number;
  y: number;
  live: boolean;
  point: LatLng;
}

/** Top: the live counter and settings row. Right: the reach rail and its buttons. */
const TOP_INSET = 68;
const RIGHT_INSET = 64;
const EDGE = 10;
/** A tap this close to a pin counts as a tap on it, so 10 px dots are easy to hit. */
const HIT_PX = 14;
const LONG_PRESS_MS = 550;
const MOVE_TOLERANCE_PX = 8;
const { detentsM } = config.app.radius;
const RAIL_MAX = detentsM[detentsM.length - 1]!;
/** Pinching out to show this many times the rail's last stop switches to city mode. */
const CITY_FACTOR = 1.6;
/** Without panning, re-fit only once the user has walked this far (GPS jitter is smaller). */
const REFIT_AFTER_M = 30;

const { atlas, refresh } = config.app;
const { maxEdgeDots } = config.app.density;
/** The share of the map's height a card may cover: a focused pin stays above it. */
const CARD_SHARE = 0.56;

/** The veil's canvas covers this box around the area snapshot's grid point. */
function boxAround(center: LatLng) {
  const k = areaKey(center, config.app.density.searchRadiusM, refresh);
  return veilBox({ lat: k.lat, lng: k.lng }, atlas.veilRadiusM);
}

export interface MarkerItem {
  key: string;
  /** "place": one spot (one or more events there); "cluster": nearby spots merged at this zoom. */
  kind: 'place' | 'cluster';
  point: LatLng;
  events: NearbyEvent[];
  /** Venue name of a place, when its events have one. */
  label: string | null;
}

/**
 * Groups events by exact spot, then merges spots falling into the same CLUSTER_PX grid square of
 * the Web Mercator world at this zoom. A grid (not distance) keeps groups stable while panning.
 * The selected event's spot never merges: its pin has to show the selection.
 */
function groupMarkers(
  events: NearbyEvent[],
  zoom: number,
  selectedId: string | null = null,
): MarkerItem[] {
  const places = new Map<string, MarkerItem>();
  for (const ev of events) {
    const key = `p:${ev.point.lat.toFixed(5)},${ev.point.lng.toFixed(5)}`;
    const place = places.get(key);
    if (place) place.events.push(ev);
    else
      places.set(key, {
        key,
        kind: 'place',
        point: ev.point,
        events: [ev],
        label: ev.venue?.name ?? null,
      });
  }
  const cells = new Map<string, MarkerItem[]>();
  const out: MarkerItem[] = [];
  for (const place of places.values()) {
    if (selectedId !== null && place.events.some((e) => e.id === selectedId)) {
      out.push(place);
      continue;
    }
    const cell = clusterCell(place.point, zoom);
    cells.set(cell, [...(cells.get(cell) ?? []), place]);
  }
  for (const [cell, group] of cells) {
    if (group.length === 1) {
      out.push(group[0]!);
      continue;
    }
    const all = group.flatMap((p) => p.events);
    out.push({
      key: `c:${zoom}:${cell}`,
      kind: 'cluster',
      point: {
        lat: group.reduce((s, p) => s + p.point.lat, 0) / group.length,
        lng: group.reduce((s, p) => s + p.point.lng, 0) / group.length,
      },
      events: all,
      label: null,
    });
  }
  return out;
}

/** A place whose hours are unknown, with its distance from the user. */
export type UnknownSpot = UnknownPlace & { distanceM: number };

/** Places closer than this on screen: only the nearest to the user shows. */
const PLACE_CELL_PX = 34;

/**
 * The places drawn at this zoom: none further out than `places.minZoom`; closer in, one per
 * PLACE_CELL_PX square of the map, the nearest to the user (the selected one always).
 */
export function thinPlaces(
  places: OpenPlace[],
  zoom: number,
  selectedId: string | null,
): OpenPlace[] {
  if (zoom < config.app.places.minZoom) return places.filter((p) => p.id === selectedId);
  const world = 512 * 2 ** zoom;
  const cells = new Map<string, OpenPlace>();
  for (const p of places) {
    const c = maplibregl.MercatorCoordinate.fromLngLat(p.point);
    const cell = `${Math.floor((c.x * world) / PLACE_CELL_PX)}:${Math.floor((c.y * world) / PLACE_CELL_PX)}`;
    const held = cells.get(cell);
    // The selected one always; then a private party (it must be seen), then the nearest.
    const beats =
      !held ||
      p.id === selectedId ||
      (held.id !== selectedId &&
        (p.privateParty !== held.privateParty ? p.privateParty : p.distanceM < held.distanceM));
    if (beats) cells.set(cell, p);
  }
  return [...cells.values()];
}

/**
 * The places with unknown hours drawn at this zoom: none further out than
 * `places.unknownMinZoom`; closer in, one per PLACE_CELL_PX square that no open place holds, the
 * nearest to the user (the selected one always).
 */
export function thinUnknown(
  unknown: UnknownSpot[],
  open: OpenPlace[],
  zoom: number,
  selectedId: string | null,
): UnknownSpot[] {
  if (zoom < config.app.places.unknownMinZoom) return unknown.filter((p) => p.id === selectedId);
  const world = 512 * 2 ** zoom;
  const cell = (p: { point: LatLng }) => {
    const c = maplibregl.MercatorCoordinate.fromLngLat(p.point);
    return `${Math.floor((c.x * world) / PLACE_CELL_PX)}:${Math.floor((c.y * world) / PLACE_CELL_PX)}`;
  };
  const taken = new Set(open.map(cell));
  const cells = new Map<string, UnknownSpot>();
  for (const p of unknown) {
    const k = cell(p);
    if (taken.has(k) && p.id !== selectedId) continue;
    const held = cells.get(k);
    if (!held || p.id === selectedId || (held.id !== selectedId && p.distanceM < held.distanceM))
      cells.set(k, p);
  }
  return [...cells.values()];
}

export function rasterStyle(): StyleSpecification {
  const r = config.map.fallbackRaster;
  return {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: r.tiles,
        tileSize: r.tileSize,
        maxzoom: r.maxZoom,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
  };
}

function fitPadding(bottomInset: number) {
  return { top: TOP_INSET, bottom: bottomInset + 16, left: 20, right: RIGHT_INSET };
}

/** Off-screen events as dots on the edge of the visible map, live ones in the live hue. */
function computeEdgeDots(m: maplibregl.Map, p: Props): EdgeDot[] {
  const el = m.getContainer();
  const rect = {
    left: EDGE,
    top: TOP_INSET - 8,
    right: el.clientWidth - EDGE,
    bottom: el.clientHeight - p.bottomInset - EDGE,
  };
  if (rect.right - rect.left < 60 || rect.bottom - rect.top < 60) return [];
  const c = m.project([p.center.lng, p.center.lat]);
  const out: EdgeDot[] = [];
  for (const ev of p.events) {
    if (out.length >= maxEdgeDots) break;
    const pt = m.project([ev.point.lng, ev.point.lat]);
    const at = clampToEdge(pt, c, rect);
    if (!at) continue;
    out.push({
      id: ev.id,
      ...at,
      live: p.pinMode === 'time' && isRunning(ev, p.now),
      point: ev.point,
    });
  }
  return out;
}

export function MapView(props: Props) {
  const { t } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const groupsRef = useRef<MarkerItem[]>([]);
  const [styleReady, setStyleReady] = useState(0);
  const { tokens, preset, name: themeName } = useTheme();
  const themeRef = useRef({ tokens, preset, name: themeName });
  themeRef.current = { tokens, preset, name: themeName };
  const hintMarkers = useRef<maplibregl.Marker[]>([]);
  const userMoved = useRef(false);
  const lastFit = useRef<{
    center: LatLng;
    radiusM: number;
    bottomInset: number;
    recenter: number;
  } | null>(null);
  const [edgeDots, setEdgeDots] = useState<EdgeDot[]>([]);
  const latest = useRef(props);
  latest.current = props;
  // The veil: one small canvas, redrawn only when what it shows changes.
  const veilCanvas = useRef<HTMLCanvasElement | null>(null);
  veilCanvas.current ??= Object.assign(document.createElement('canvas'), {
    width: atlas.canvasPx,
    height: atlas.canvasPx,
  });
  const boxKey = areaKey(props.center, config.app.density.searchRadiusM, refresh);
  const box = useMemo(
    () => boxAround(props.center),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boxKey.lat, boxKey.lng],
  );
  const boxRef = useRef(box);
  boxRef.current = box;
  const redrawVeil = (m: maplibregl.Map) => {
    const p = latest.current;
    const ctx = veilCanvas.current!.getContext('2d');
    if (!ctx || !m.getSource('veil')) return;
    const { tokens } = themeRef.current;
    drawVeil(ctx, {
      box: boxRef.current,
      colour: tokens.veil,
      cells: p.lit ?? [],
      cellRadiusM: p.cellRadiusM,
      reach: { centre: p.center, radiusM: p.radiusM },
      light: { colour: tokens.reachLight, opacity: tokens.reachLightOpacity },
    });
    uploadVeil(m);
  };

  // Create the map once.
  useEffect(() => {
    const m = new maplibregl.Map({
      container: container.current!,
      style: config.map.styleUrl,
      center: [props.center.lng, props.center.lat],
      zoom: region.defaultZoom,
      minZoom: config.map.minZoom,
      maxZoom: config.map.maxZoom,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      // Battery and data: tiles cached for a week are good enough; don't re-download them.
      refreshExpiredTiles: false,
      fadeDuration: 0,
    });
    m.touchZoomRotate.disableRotation();
    // OSM attribution is required; bottom-left sits just above the time line.
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    map.current = m;

    let fellBack = false;
    m.on('error', (e) => {
      // Vector style unreachable → plain OSM raster so the map is never blank.
      if (!fellBack && !m.isStyleLoaded()) {
        fellBack = true;
        console.warn('Map style failed, falling back to raster tiles', e.error);
        m.setStyle(rasterStyle());
      }
    });
    m.on('style.load', () => {
      const p = latest.current;
      // Under the basemap labels and below the pins. Its lit disc shows the reach.
      addVeil(m, veilCanvas.current!, boxRef.current);
      paintVeil(m, themeRef.current.tokens);
      addReachCircle(m, p.center, p.radiusM);
      const th = themeRef.current;
      addDragRing(m, dragRingColour(th.name));
      addPinLayers(m);
      applyPinPaint(m, pinPaint(th.tokens, th.preset, th.name));
      setStyleReady((n) => n + 1);
    });
    m.once('load', () => {
      // Compact attribution starts expanded on wide viewports; start it collapsed (the ⓘ opens it).
      container.current
        ?.querySelector('.maplibregl-ctrl-attrib')
        ?.classList.remove('maplibregl-compact-show');
    });
    // Gestures carry an originalEvent; our own fitBounds/easeTo calls do not.
    const markMoved = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) userMoved.current = true;
    };
    m.on('dragstart', markMoved);
    m.on('zoomstart', markMoved);

    // Pinching out far past the rail's last stop asks for the whole city.
    m.on('zoomend', (e) => {
      const p = latest.current;
      if (!e.originalEvent || p.radiusM > RAIL_MAX) return;
      const b = m.getBounds();
      const c = m.getCenter();
      const half = Math.min(
        distanceM({ lat: c.lat, lng: c.lng }, { lat: b.getNorth(), lng: c.lng }),
        distanceM({ lat: c.lat, lng: c.lng }, { lat: c.lat, lng: b.getEast() }),
      );
      if (half > RAIL_MAX * CITY_FACTOR) p.onCity();
    });

    // Long-press = plan from here. A move, a second finger or a drag cancels it.
    let press: { timer: number; x: number; y: number } | null = null;
    let pressed = false;
    const cancel = () => {
      if (press) clearTimeout(press.timer);
      press = null;
    };
    const start = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      cancel();
      pressed = false;
      if ('points' in e && e.points.length > 1) return;
      const at = e.lngLat;
      press = {
        x: e.point.x,
        y: e.point.y,
        timer: window.setTimeout(() => {
          press = null;
          pressed = true;
          navigator.vibrate?.(10);
          latest.current.onSetPoint({ lat: at.lat, lng: at.lng });
        }, LONG_PRESS_MS),
      };
    };
    const moved = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if (press && Math.hypot(e.point.x - press.x, e.point.y - press.y) > MOVE_TOLERANCE_PX)
        cancel();
    };
    m.on('touchstart', start);
    m.on('mousedown', start);
    m.on('touchmove', moved);
    m.on('mousemove', moved);
    m.on('touchend', cancel);
    m.on('touchcancel', cancel);
    m.on('mouseup', cancel);
    m.on('dragstart', cancel);
    m.on('zoomstart', cancel);
    m.on('contextmenu', (e) => {
      // Desktop: right-click does the same; on touch the timer above already fired.
      e.preventDefault();
      if (pressed) return;
      cancel();
      latest.current.onSetPoint({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    });

    // A tap selects the nearest pin within reach of the finger; on empty map it closes the card.
    m.on('click', (e) => {
      if (pressed) {
        pressed = false;
        return;
      }
      if ((e.originalEvent.target as HTMLElement).closest('.maplibregl-marker')) return;
      const box: [maplibregl.PointLike, maplibregl.PointLike] = [
        [e.point.x - HIT_PX, e.point.y - HIT_PX],
        [e.point.x + HIT_PX, e.point.y + HIT_PX],
      ];
      const hits = m.getLayer('pin-disc')
        ? m.queryRenderedFeatures(box, { layers: PIN_HIT_LAYERS })
        : [];
      const hit = hits
        .map((f) => {
          const [lng, lat] = (f.geometry as { coordinates: [number, number] }).coordinates;
          const pt = m.project([lng, lat]);
          return { f, d: Math.hypot(pt.x - e.point.x, pt.y - e.point.y) };
        })
        .sort((a, b) => a.d - b.d)[0]?.f;
      const place = hit
        ? undefined
        : (m.getLayer('place-disc')
            ? m.queryRenderedFeatures(box, { layers: PLACE_HIT_LAYERS })
            : [])[0];
      if (place) {
        latest.current.onSelectOpenPlace(place.properties.id as string);
        return;
      }
      if (hit) {
        const key = hit.properties.key as string;
        const group = groupsRef.current.find((g) => g.key === key);
        if (!group) return;
        const ids = group.events.map((ev) => ev.id);
        if (group.kind === 'cluster') {
          // One move to where every spot shows, kept on screen; spots that never part: the list.
          const points = group.events.map((ev) => ev.point);
          const split = splitZoom(points, Math.round(m.getZoom()), config.map.maxZoom);
          if (split === null) {
            latest.current.onSelectPlace(ids);
            return;
          }
          const bounds = points.reduce(
            (b, p) => b.extend([p.lng, p.lat]),
            new maplibregl.LngLatBounds(
              [points[0]!.lng, points[0]!.lat],
              [points[0]!.lng, points[0]!.lat],
            ),
          );
          const fit = m.cameraForBounds(bounds, { padding: 48 })?.zoom ?? split;
          const zoom =
            split <= fit ? split : Math.max(Math.round(m.getZoom()) + 1, Math.floor(fit));
          m.easeTo({ center: bounds.getCenter(), zoom });
          return;
        }
        if (ids.length === 1) latest.current.onSelect(ids[0]!);
        else latest.current.onSelectPlace(ids);
        return;
      }
      latest.current.onSelect(null);
    });
    return () => {
      cancel();
      m.remove();
      map.current = null;
      hintMarkers.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useMapTheme(map);

  useEffect(() => {
    const m = map.current;
    if (m?.getLayer(DRAG_LAYER))
      m.setPaintProperty(DRAG_LAYER, 'line-color', dragRingColour(themeName));
  }, [themeName, styleReady]);

  // Rail drag: the map zooms with the finger. The dashed ring (vector map) or the circle
  // (raster fallback) follows it. No animation: this runs every frame of the drag.
  useEffect(() => {
    const m = map.current;
    const r = props.previewRadiusM;
    if (!m) return;
    showDragRing(m, props.center, r);
    if (r === null) return;
    (m.getSource(RADIUS_SOURCE) as GeoJSONSource | undefined)?.setData(
      radiusFeature(props.center, r),
    );
    const [w, s, e, n] = circleBounds(props.center, r);
    const cam = m.cameraForBounds(
      [
        [w, s],
        [e, n],
      ],
      { padding: fitPadding(props.bottomInset), maxZoom: 17 },
    );
    if (cam) m.jumpTo(cam);
  }, [props.previewRadiusM, props.center, props.bottomInset]);

  // The reach always follows the user; the view fits to it only when that won't fight the user:
  // on a new radius or layout, on "locate", or when the user has walked on while the map still
  // shows the reach. GPS updates alone never yank back a map the user has panned or zoomed.
  useEffect(() => {
    const m = map.current;
    if (!m || props.previewRadiusM !== null) return;
    (m.getSource(RADIUS_SOURCE) as GeoJSONSource | undefined)?.setData(
      radiusFeature(props.center, props.radiusM),
    );
    if (props.coarse) return;
    const last = lastFit.current;
    const forced =
      !last ||
      last.radiusM !== props.radiusM ||
      last.bottomInset !== props.bottomInset ||
      last.recenter !== props.recenter;
    if (!forced && (userMoved.current || distanceM(last.center, props.center) < REFIT_AFTER_M))
      return;
    userMoved.current = false;
    lastFit.current = {
      center: props.center,
      radiusM: props.radiusM,
      bottomInset: props.bottomInset,
      recenter: props.recenter,
    };
    const [w, s, e, n] = circleBounds(props.center, props.radiusM);
    m.fitBounds(
      [
        [w, s],
        [e, n],
      ],
      { padding: fitPadding(props.bottomInset), duration: 450, maxZoom: 17 },
    );
  }, [
    props.center.lat,
    props.center.lng,
    props.radiusM,
    props.bottomInset,
    props.recenter,
    props.previewRadiusM,
    props.coarse,
  ]);

  // A search result opened from the list: fly to it, keeping the zoom unless far out.
  useEffect(() => {
    const m = map.current;
    const f = props.flyTo;
    if (!m || !f) return;
    userMoved.current = true;
    m.easeTo({
      center: [f.point.lng, f.point.lat],
      zoom: Math.max(m.getZoom(), 15),
      duration: 700,
    });
  }, [props.flyTo?.seq]);

  // A list row opened: keep the view when its pin already shows above the card; otherwise widen
  // the view just enough to hold it (never zooming in).
  useEffect(() => {
    const m = map.current;
    const f = props.focus;
    if (!m || !f) return;
    const el = m.getContainer();
    // The card this row opened sits on the time line (its height, not its place: it is still
    // rising); before it is there, assume a tall one.
    const card = document.querySelector<HTMLElement>('.sheet__card');
    const covered = card
      ? props.bottomInset + card.offsetHeight
      : Math.round(el.clientHeight * CARD_SHARE);
    const pad = {
      top: TOP_INSET + 24,
      bottom: Math.max(props.bottomInset + 40, Math.min(covered + 36, el.clientHeight - 200)),
      left: 40,
      right: RIGHT_INSET + 24,
    };
    const at = m.project([f.point.lng, f.point.lat]);
    const right = el.clientWidth - pad.right;
    const bottom = el.clientHeight - pad.bottom;
    if (at.x >= pad.left && at.x <= right && at.y >= pad.top && at.y <= bottom) return;
    const bounds = new maplibregl.LngLatBounds(
      m.unproject([pad.left, bottom]),
      m.unproject([right, pad.top]),
    ).extend([f.point.lng, f.point.lat]);
    userMoved.current = true;
    m.fitBounds(bounds, { padding: pad, maxZoom: m.getZoom(), duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus?.seq]);

  // Where distances count from: footprints at the person, or at the spot a long-press held. One
  // mark only, never a dot or a pin, so it can't be taken for an event; taps go through it.
  const showMe = props.pinned || props.located;
  useEffect(() => {
    const m = map.current;
    if (!m || !showMe) return;
    const el = document.createElement('div');
    el.className = 'me-mark';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', t(props.pinned ? 'point.label' : 'map.me'));
    el.innerHTML = `<svg viewBox="-1 -1 26 26" aria-hidden="true"><path class="me-mark__edge" d="${FEET_PATH}"/><path class="me-mark__ink" d="${FEET_PATH}"/></svg>`;
    const marker = new maplibregl.Marker({ element: el }).setLngLat(props.center).addTo(m);
    return () => {
      marker.remove();
    };
  }, [showMe, props.pinned, props.center.lat, props.center.lng, t]);

  // Help alerts (PLAN.md step 12): a blinking dot where each person last was.
  const helpKey = (props.helpDots ?? []).map((d) => `${d.id}@${d.lat},${d.lng}`).join('|');
  useEffect(() => {
    const m = map.current;
    if (!m || !props.helpDots?.length) return;
    const markers = props.helpDots.map((d) => {
      const el = document.createElement('div');
      el.className = 'help-dot';
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', t('help.dot', { name: d.name ?? '?' }));
      return new maplibregl.Marker({ element: el }).setLngLat([d.lng, d.lat]).addTo(m);
    });
    return () => markers.forEach((mk) => mk.remove());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [helpKey, t]);

  // The map container may have been display:none.
  useEffect(() => {
    if (!props.hidden) map.current?.resize();
  }, [props.hidden]);

  // Re-group markers only when the zoom level changes, not on every pan frame.
  const [zoom, setZoom] = useState(region.defaultZoom);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const update = () => setZoom(Math.round(m.getZoom()));
    m.on('zoomend', update);
    return () => {
      m.off('zoomend', update);
    };
  }, []);

  // Pins: one GeoJSON source drawn by symbol layers. Places that would overlap at this
  // zoom merge into a count bubble that zooms in; rebuilt on data, selection, time or zoom.
  useEffect(() => {
    const groups = groupMarkers(props.events, zoom, props.selectedId);
    groupsRef.current = groups;
    const src = map.current?.getSource(PIN_SOURCE) as GeoJSONSource | undefined;
    src?.setData(
      pinFeatures(groups, {
        now: props.now,
        center: props.center,
        radiusM: props.radiusM,
        selectedId: props.selectedId,
        mode: props.pinMode,
        unread: props.unread,
        went: props.went,
        seats: props.seats,
      }),
    );
  }, [
    props.events,
    props.unread,
    props.went,
    props.seats,
    props.selectedId,
    props.now,
    props.center,
    props.radiusM,
    props.pinMode,
    zoom,
    styleReady,
  ]);

  // Open places: thinned per zoom, redrawn on data, selection or zoom.
  useEffect(() => {
    const src = map.current?.getSource(PLACE_SOURCE) as GeoJSONSource | undefined;
    src?.setData({
      type: 'FeatureCollection',
      features: [
        ...thinPlaces(props.places, zoom, props.selectedPlaceId).map((p) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [p.point.lng, p.point.lat] },
          properties: {
            id: p.id,
            glyph: p.kind.glyph,
            selected: p.id === props.selectedPlaceId,
            party: p.privateParty,
            unknown: false,
          },
        })),
        ...thinUnknown(
          props.unknownPlaces ?? [],
          thinPlaces(props.places, zoom, null),
          zoom,
          props.selectedPlaceId,
        ).map((p) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [p.point.lng, p.point.lat] },
          properties: {
            id: p.id,
            glyph: p.kind.glyph,
            selected: p.id === props.selectedPlaceId,
            party: false,
            unknown: true,
          },
        })),
      ],
    });
  }, [props.places, props.unknownPlaces, props.selectedPlaceId, zoom, styleReady]);

  // The veil follows the snapshot's grid point; its canvas is redrawn only when the lit cells, the
  // reach (a detent released, locate, long-press) or the theme change. Pan and zoom never redraw
  // it: the GPU moves the texture and the zoom fade is a style expression.
  useEffect(() => {
    if (map.current) moveVeil(map.current, box);
  }, [box]);
  useEffect(() => {
    if (map.current) paintVeil(map.current, tokens);
  }, [tokens, styleReady]);
  useEffect(() => {
    if (map.current) redrawVeil(map.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    props.lit,
    props.cellRadiusM,
    props.center,
    props.radiusM,
    tokens.veil,
    tokens.reachLight,
    tokens.reachLightOpacity,
    box,
    styleReady,
  ]);

  // Day/night or preset changed: pin colours are paint properties, no sprite rebuild.
  useEffect(() => {
    if (map.current) applyPinPaint(map.current, pinPaint(tokens, preset, themeName));
  }, [tokens, preset, themeName, styleReady]);

  // The hotspot marker: the busiest cell within the search area, outside the reach.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    for (const mk of hintMarkers.current) mk.remove();
    hintMarkers.current = [];
    const hot = props.hotspot && props.hotspot.outsideCount > 0 ? props.hotspot : null;
    if (!hot) return;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'hotspot';
    el.innerHTML = '<span class="hotspot__ring" aria-hidden="true"></span>';
    el.append(
      Object.assign(document.createElement('span'), {
        className: 'hotspot__count',
        textContent: String(hot.count),
      }),
    );
    el.setAttribute(
      'aria-label',
      t('hotspot.label', { place: hot.topVenue ?? t('guide.place'), count: hot.count }),
    );
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      latest.current.onHotspot();
    });
    hintMarkers.current.push(new maplibregl.Marker({ element: el }).setLngLat(hot.center).addTo(m));
  }, [props.hotspot, t]);

  // Edge dots follow the map as it moves.
  useEffect(() => {
    const m = map.current;
    if (!m || props.hidden) {
      setEdgeDots([]);
      return;
    }
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setEdgeDots(computeEdgeDots(m, latest.current)));
    };
    update();
    m.on('move', update);
    m.on('resize', update);
    return () => {
      cancelAnimationFrame(frame);
      m.off('move', update);
      m.off('resize', update);
    };
  }, [props.events, props.center, props.now, props.pinMode, props.bottomInset, props.hidden]);

  return (
    <div className="map" hidden={props.hidden}>
      <div ref={container} className="map__canvas" />
      {edgeDots.map((d) => (
        <button
          key={d.id}
          type="button"
          className={`edge-dot${d.live ? ' is-live' : ''}`}
          style={{ left: d.x, top: d.y }}
          tabIndex={-1}
          aria-hidden
          onClick={() => map.current?.easeTo({ center: [d.point.lng, d.point.lat], duration: 600 })}
        />
      ))}
    </div>
  );
}

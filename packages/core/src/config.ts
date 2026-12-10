import appJson from '../../../config/app.json';
import categoriesJson from '../../../config/categories.json';
import mapJson from '../../../config/map.json';
import plansJson from '../../../config/plans.json';
import regionsJson from '../../../config/regions.json';
import seasonsJson from '../../../config/seasons.json';
import sourcesJson from '../../../config/sources.json';
import themeJson from '../../../config/theme.json';
import {
  appConfigSchema,
  categoriesConfigSchema,
  mapConfigSchema,
  plansConfigSchema,
  regionsConfigSchema,
  seasonsConfigSchema,
  sourcesConfigSchema,
  themeConfigSchema,
} from './schemas.js';
import { distanceM, isInBbox, isInOutline } from './geo.js';
import { checkPlans } from './plans.js';
import type {
  AppConfig,
  Category,
  LatLng,
  MapConfig,
  PlansConfig,
  Region,
  Season,
  Source,
  ThemeConfig,
} from './types.js';

export interface HappowConfig {
  app: AppConfig;
  categories: Category[];
  regions: Region[];
  map: MapConfig;
  sources: Source[];
  theme: ThemeConfig;
  plans: PlansConfig;
  seasons: Season[];
}

/**
 * Fills `{siteUrl}` and `{contactEmail}`. A missing contact drops its part with the
 * separator before it ("; {contactEmail}"), so the User-Agent stays well-formed.
 */
export function siteTemplate(
  s: string,
  app: { site: { url: string }; legal: { contactEmail: string | null } },
): string {
  const email = app.legal.contactEmail;
  return s
    .replace(/[;,]?\s*\{contactEmail\}/g, (m) => (email ? m.replace('{contactEmail}', email) : ''))
    .replaceAll('{siteUrl}', app.site.url);
}

/** Parse and cross-check the JSON files in /config. Throws with a readable message on any mistake. */
export function loadConfig(): HappowConfig {
  const app = appConfigSchema.parse(appJson);
  app.ingest.userAgent = siteTemplate(app.ingest.userAgent, app);
  const { categories } = categoriesConfigSchema.parse(categoriesJson);
  const { regions } = regionsConfigSchema.parse(regionsJson);
  const map = mapConfigSchema.parse(mapJson);
  const { sources } = sourcesConfigSchema.parse(sourcesJson);
  const theme = themeConfigSchema.parse(themeJson);
  const plans = plansConfigSchema.parse(plansJson);
  const { seasons } = seasonsConfigSchema.parse(seasonsJson);

  const errors: string[] = [];
  const dupes = (ids: string[]) => ids.filter((id, i) => ids.indexOf(id) !== i);
  for (const d of dupes(categories.map((c) => c.id))) errors.push(`duplicate category "${d}"`);
  for (const d of dupes(regions.map((r) => r.id))) errors.push(`duplicate region "${d}"`);
  for (const d of dupes(seasons.map((s) => s.id))) errors.push(`duplicate season "${d}"`);
  const seasonCategories = new Set(categories.map((c) => c.id));
  for (const s of seasons)
    for (const c of s.categories)
      if (!seasonCategories.has(c)) errors.push(`season "${s.id}" has unknown category "${c}"`);
  if (!regions.some((r) => r.id === app.defaultRegion))
    errors.push(`defaultRegion "${app.defaultRegion}" is not in regions.json`);
  const { minM, maxM, defaultM } = app.radius;
  if (!(minM <= defaultM && defaultM <= maxM))
    errors.push('radius must satisfy minM ≤ defaultM ≤ maxM');
  const det = app.radius.detentsM;
  if (det.some((d, i) => i > 0 && d <= det[i - 1]!) || det[0]! < minM || det.at(-1)! > maxM)
    errors.push('radius.detentsM must ascend within minM–maxM');
  if (!det.includes(defaultM)) errors.push('radius.defaultM must be one of radius.detentsM');
  if (app.h3.densityResolution >= app.h3.eventResolution)
    errors.push('h3.densityResolution must be coarser (lower) than h3.eventResolution');
  if (app.atlas.fadeZoom.full <= app.atlas.fadeZoom.gone)
    errors.push('atlas.fadeZoom.full must be a closer (higher) zoom than atlas.fadeZoom.gone');
  if (app.atlas.veilRadiusM < app.radius.detentsM.at(-1)!)
    errors.push('atlas.veilRadiusM must cover the largest reach detent');
  if (app.density.searchRadiusM < app.radius.defaultM)
    errors.push('density.searchRadiusM must be at least radius.defaultM');
  if (!app.timeWindows.some((w) => w.id === app.defaultTimeWindow))
    errors.push(`defaultTimeWindow "${app.defaultTimeWindow}" is not in timeWindows`);
  for (const d of dupes(app.timeWindows.map((w) => w.id)))
    errors.push(`duplicate time window "${d}"`);
  for (const w of app.timeWindows)
    if ('days' in w && w.days * 24 > app.ingest.lookaheadHours)
      errors.push(`time window "${w.id}" reaches past ingest.lookaheadHours`);
  for (const d of dupes(sources.map((s) => s.id))) errors.push(`duplicate source "${d}"`);
  const categoryIds = new Set(categories.map((c) => c.id));
  for (const s of sources) {
    for (const r of s.regionIds)
      if (!regions.some((reg) => reg.id === r))
        errors.push(`source "${s.id}" lists unknown region "${r}"`);
    for (const [label, c] of Object.entries(s.categoryMap))
      if (!categoryIds.has(c))
        errors.push(`source "${s.id}" maps "${label}" to unknown category "${c}"`);
    for (const c of s.defaultCategories)
      if (!categoryIds.has(c)) errors.push(`source "${s.id}" defaults to unknown category "${c}"`);
    for (const label of Object.keys(s.categoryMap))
      if (label !== label.toLowerCase())
        errors.push(`source "${s.id}" categoryMap key "${label}" must be lower-case`);
  }
  const placeTags = new Set<string>();
  for (const k of app.places.kinds) {
    if (!categoryIds.has(k.category))
      errors.push(`place kind "${k.tag}" follows unknown category "${k.category}"`);
    for (const tag of [k.tag, ...k.alsoTags]) {
      if (placeTags.has(tag)) errors.push(`place tag "${tag}" is listed twice`);
      placeTags.add(tag);
    }
  }
  for (const [type, c] of Object.entries(app.extraction.schemaTypeMap))
    if (!categoryIds.has(c))
      errors.push(`extraction.schemaTypeMap maps "${type}" to unknown category "${c}"`);
  const widest = Math.max(...app.refresh.areaRadiiM);
  if (widest < Math.max(app.radius.maxM, app.density.searchRadiusM))
    errors.push('refresh.areaRadiiM must cover radius.maxM and density.searchRadiusM');
  for (const r of regions) {
    for (const s of r.enabledSources)
      if (!sources.some((src) => src.id === s))
        errors.push(`region "${r.id}" enables unknown source "${s}"`);
    if (r.outline?.some(([lng, lat]) => !isInBbox({ lat, lng }, r.bbox)))
      errors.push(`region "${r.id}" has an outline corner outside its bbox`);
    try {
      new Intl.DateTimeFormat('en', { timeZone: r.timezone });
    } catch {
      errors.push(`region "${r.id}" has invalid timezone "${r.timezone}"`);
    }
  }
  for (const d of dupes(theme.presets.map((p) => p.id))) errors.push(`duplicate preset "${d}"`);
  const preset = theme.presets.find((p) => p.id === theme.defaultPreset);
  if (!preset) errors.push(`defaultPreset "${theme.defaultPreset}" is not in theme.json`);
  else if (preset.tier !== 'anonymous') errors.push('defaultPreset must be open to everyone');
  for (const d of dupes(app.onboarding.offers.map((o) => o.feature)))
    errors.push(`onboarding offers "${d}" twice`);
  for (const o of app.onboarding.offers)
    if (app.onboarding.on.includes(o.feature))
      errors.push(`onboarding offers "${o.feature}", which is on from the start`);
  errors.push(...checkPlans(plans));
  if (errors.length) throw new Error(`Invalid config:\n- ${errors.join('\n- ')}`);
  return { app, categories, regions, map, sources, theme, plans, seasons };
}

/** Whether a point is in a region: inside its bbox and, where it has one, its outline. */
export function isInRegion(p: LatLng, r: Pick<Region, 'bbox' | 'outline'>): boolean {
  return isInBbox(p, r.bbox) && (!r.outline || isInOutline(p, r.outline));
}

/**
 * The region a point is in: the one that holds it, the nearest centre first where two overlap. A
 * fallback region (the whole country) counts only where no other region holds the point; null
 * outside every region. Clients pick their region with this from `GET /api/config`.
 */
export function regionAt(config: Pick<HappowConfig, 'regions'>, p: LatLng): Region | null {
  const inside = config.regions.filter((r) => isInRegion(p, r));
  const specific = inside.filter((r) => !r.fallback);
  const pool = specific.length ? specific : inside;
  if (pool.length < 2) return pool[0] ?? null;
  return pool.reduce((a, b) => (distanceM(p, b.center) < distanceM(p, a.center) ? b : a));
}

/**
 * The region something at `p` is stored in: the region the client asked for when it holds the
 * point (and is not a fallback), else the region the point is in; null outside every region.
 */
export function regionForPoint(
  config: Pick<HappowConfig, 'regions'>,
  p: LatLng,
  askedId?: string,
): Region | null {
  const asked = askedId ? config.regions.find((r) => r.id === askedId) : undefined;
  if (asked && !asked.fallback && isInRegion(p, asked)) return asked;
  return regionAt(config, p);
}

/**
 * The town an address without one is looked up in: the region's first locality or its name. Null
 * for a fallback region, whose name is a country, not a town.
 */
export function regionCity(r: Region): string | null {
  return r.fallback ? null : (r.localities?.[0] ?? r.name[r.locale]);
}

export function getRegion(config: HappowConfig, id?: string): Region {
  const wanted = id || config.app.defaultRegion;
  return (
    config.regions.find((r) => r.id === wanted) ??
    config.regions.find((r) => r.id === config.app.defaultRegion)!
  );
}

/** The place kind an OSM tag is read as (its own tag or one of its `alsoTags`); null if none. */
export function placeKindTag(
  kinds: readonly { tag: string; alsoTags: readonly string[] }[],
  tag: string,
): string | null {
  return kinds.find((k) => k.tag === tag || k.alsoTags.includes(tag))?.tag ?? null;
}

import type { NearbyEvent } from '@happow/core';
import { useI18n } from '../i18n';
import { Icon } from './Icons';
import { BuildingDrawing, insideText } from './Inside';
import { VenueLines } from './ListView';

/**
 * The events of one building by floor, top floor first, each floor by start time; events that
 * give no floor come last. Null when none gives a floor: the list stays one block.
 */
export function byFloor(
  events: NearbyEvent[],
): { floor: number | null; events: NearbyEvent[] }[] | null {
  if (!events.some((e) => e.inside?.floor != null)) return null;
  const floors = new Map<number | null, NearbyEvent[]>();
  for (const e of events) {
    const f = e.inside?.floor ?? null;
    floors.set(f, [...(floors.get(f) ?? []), e]);
  }
  return [...floors.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : b - a))
    .map(([floor, list]) => ({
      floor,
      events: list.sort((x, y) => x.startAt.localeCompare(y.startAt)),
    }));
}

/**
 * One place with several events (cinema screenings, a festival's stages): the pin opens this list
 * instead of drawing a pin per event, sorted by start time.
 */
export function PlaceCard({
  events,
  now,
  onSelect,
  onClose,
}: {
  events: NearbyEvent[];
  now: Date;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const sorted = [...events].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const venue = sorted[0]?.venue?.name;
  const floors = byFloor(sorted);
  const tallest = Math.max(
    0,
    ...sorted.map((e) => Math.max(e.inside?.floors ?? 0, (e.inside?.floor ?? 0) + 1)),
  );
  return (
    <article className="event-card place-card" aria-labelledby="place-title">
      <header className="event-card__head">
        <div className="event-card__titles">
          <div className="event-card__cats">{t('place.title', { count: sorted.length })}</div>
          {venue && <h2 id="place-title">{venue}</h2>}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t('event.close')}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {floors ? (
        <div className="place-card__floors">
          {floors.map((g) => (
            <section key={String(g.floor)} className="place-card__floor">
              <h3 className="place-card__floor-head">
                {g.floor !== null && (
                  <BuildingDrawing inside={{ floor: g.floor, floors: tallest }} size={0.5} />
                )}
                <span>
                  {g.floor === null ? t('place.floorUnknown') : insideText({ floor: g.floor }, t)}
                </span>
              </h3>
              <VenueLines events={g.events} now={now} anchor={now} onSelect={onSelect} />
            </section>
          ))}
        </div>
      ) : (
        <VenueLines events={sorted} now={now} anchor={now} onSelect={onSelect} />
      )}
    </article>
  );
}

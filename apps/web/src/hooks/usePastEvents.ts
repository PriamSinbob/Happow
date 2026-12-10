import { useEffect, useState } from 'react';
import type { LatLng, NearbyEvent } from '@happow/core';
import type { EventRepository } from '../data';

/**
 * Yesterday (PLAN.md step 6): the events of the hours before now around `center`, ended ones
 * included, read only while the feature is on. The minute clock re-asks; the repository answers
 * from its snapshot until the step ends.
 */
export function usePastEvents(
  repo: EventRepository,
  center: LatLng,
  radiusM: number,
  enabled: boolean,
  now: Date,
): NearbyEvent[] {
  const [events, setEvents] = useState<NearbyEvent[]>([]);
  useEffect(() => {
    if (!enabled || !repo.past) {
      setEvents([]);
      return;
    }
    let live = true;
    repo.past(center, radiusM).then(
      // The same snapshot keeps the same array, so the map is not redrawn every minute.
      (list) =>
        live &&
        setEvents((prev) =>
          prev.length === list.length &&
          prev.every((e, i) => {
            const n = list[i]!;
            return (
              e.id === n.id &&
              e.distanceM === n.distanceM &&
              e.startAt === n.startAt &&
              e.endAt === n.endAt &&
              e.title === n.title
            );
          })
            ? prev
            : list,
        ),
      () => {
        /* offline: keep what we have */
      },
    );
    return () => {
      live = false;
    };
  }, [repo, center, radiusM, enabled, now]);
  return events;
}

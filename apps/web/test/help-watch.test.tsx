import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HelpAlertRow, HelpPhotoShownRow } from '@happow/core';
import { HelpWatchBar } from '../src/components/Help';
import { I18nProvider } from '../src/i18n';

/** Help asked of you: alerts on now stay; an ended alert's photo row can be hidden on this device. */

vi.mock('maplibre-gl', () => ({ default: {} }));

const photo = (id: string, name: string): HelpPhotoShownRow => ({
  id,
  name,
  takenAt: '2026-12-11T20:00:00Z',
  until: '2026-12-12T04:02:00Z',
});
const alert = (id: string, name: string): HelpAlertRow => ({
  id,
  name,
  startedAt: '2026-12-11T22:00:00Z',
  endsAt: '2026-12-11T22:30:00Z',
  lat: 51.1,
  lng: 17.03,
  locatedAt: '2026-12-11T22:01:00Z',
});

const bar = (alerts: HelpAlertRow[], photos: HelpPhotoShownRow[]) =>
  render(
    <I18nProvider initial="en">
      <HelpWatchBar alerts={alerts} photos={photos} onShow={() => {}} />
    </I18nProvider>,
  );

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('the help watch bar', () => {
  it("hides an ended alert's photo row for good on this device, and only that one", () => {
    bar([], [photo('a1', 'Ala'), photo('a2', 'Ola')]);
    expect(screen.getByText(/Ala's alert has ended/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Hide this notice' })[0]!);
    expect(screen.queryByText(/Ala's alert has ended/)).toBeNull();
    expect(screen.getByText(/Ola's alert has ended/)).toBeTruthy();
    cleanup();
    bar([], [photo('a1', 'Ala'), photo('a2', 'Ola')]);
    expect(screen.queryByText(/Ala's alert has ended/)).toBeNull();
    expect(screen.getByText(/Ola's alert has ended/)).toBeTruthy();
  });

  it('shows two alerts at once, one row each, and none of them can be hidden', () => {
    bar([alert('a1', 'Ala'), alert('a2', 'Ola')], [photo('a1', 'Ala')]);
    expect(screen.getByText(/Ala asked for help/)).toBeTruthy();
    expect(screen.getByText(/Ola asked for help/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Show' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Hide this notice' })).toBeNull();
  });
});

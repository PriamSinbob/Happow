# Happow — development plan

Dec 10, 2026

What gets built next, in order, from the owner's decisions in [PURPOSE.md](PURPOSE.md). Each step is built in the web app (the reference client), one PR at a time with the owner's OK, with Polish and English strings and tests as in CLAUDE.md. New glyphs need the owner's OK first. The native apps ([NATIVE.md](NATIVE.md)) follow once the web app has phases 1 and 2.

## Phase 1 — the launch in Wrocław, for students

### 1. A free plan that does everything; early users keep premium

- **Before:** the free account plan (`config/plans.json`) allowed 1 private event and 15 events a month and 5 photo reads; groups had a cap (`too_many_groups`). `earlyAccess` gave everyone premium until 2026-11-30 and has ended.
- **Change:** free limits high enough that a student can host weekly and invite a dorm (limits only against abuse); groups without a practical cap. Premium keeps only extras that cost money to run (photo reads in volume, alerts for new dates, sync). A lasting premium grant for accounts made before the public launch, and a plain note of which features are premium.
- **Done when:** a free account can do everything the app offers; early accounts have premium with no end date; config only.
- **Built:** free limits 60 events, 30 private events and 20 reads a month; group caps 100 groups and 2,000 contacts and invitations; `plans.earlyUsers` gives premium with no end to accounts created before its day, from the account's creation date, with no migration.

### 2. Where inside a building

- **Today:** nothing; many events at one address share one pin, with the multi-event picker from PR #74.
- **Change:** an optional "where inside" on public and private events: floor, left or right of the stairs or lift, flat number, a short area note. The card shows a simple drawing of the building with the floor marked. Tapping a building's pin lists every event inside by floor and start time.
- **Done when:** a party on the 7th floor, right of the lift, flat 72, can be found by someone who has never been in the building.

### 3. Groups for classes and dorms

- **Today:** contacts (by contact link, mutual), named groups of contacts, and inviting a group to a private event.
- **Change:** groups that also hold email addresses of people not on Happow yet; tags; a group join link where people agree to be added (the shared-address version waits for receiving email, FUTURE.md). Group invitations show as one list of the group's events, so students see which parties are on and when.
- **Done when:** a dorm of 200 can be invited to a party in one step, and new people join the group by link.

### 4. Two faces: finding and hosting

- **Today:** adding and managing are spread over the add forms, the organiser panel, private events and contacts.
- **Change:** one switch between the finding face (map, list, time line) and the hosting face (your events, places, groups and guests, with adding first). In a place with nothing listed, the map says so and offers to add the first event.
- **Done when:** someone can go from "nothing here" to a posted event in a few taps, and back to finding.

### 5. Welcome and feature offers

- **Today:** no onboarding; the canvas has a "Lab" screen, now dropped.
- **Change:** a short welcome tutorial; switches for features in settings; later features offered by a popup to accept and try, saying everything is in settings. The owner decides which features are on from the start and what triggers an offer (REDESIGN.md §5).
- **Done when:** a new user sees a small app on day one and is offered more step by step, and nothing is hidden for good.

## Phase 2 — time in both directions

### 6. Yesterday

- **Today:** the time line runs forward only. Public events are kept after they end (only private ones are deleted), so history since ingest began in October exists.
- **Change:** the time line also runs back 24 h: ended events as hollow marks, the ones you went to solid; the street's weekly rhythm. What "reopen a similar event" means is for the owner to say (re-add it, follow it, or be told when it returns).

### 7. Places and deals at the chosen time

- **Today:** "open now" is worked out on the phone from opening hours (`packages/core/src/openingHours.ts`).
- **Change:** places show whether they are open at the time chosen on the time line, not only now. Deals (happy hours, discounts) are labels on a place with their own weekly hours, shown ahead of time; never pins.

### 8. Repeat visits look wider

- **Change:** the phone remembers the last view; a second visit the same evening starts one step wider or later.

### 9. Quick-view labels

- **Today:** rule glyphs on rows (PR #90).
- **Change:** more wordless labels on rows and cards (free, outdoors, kids, length, price) so people choose without opening details. New glyphs need the owner's OK.

## Phase 3 — linked events, venues and safety

### 10. Chains

- New `series` and `series_members`; a chip isolates a chain on the map; a stop counts as visited on the "I'm here" tap (no stamps); the next open stop with its walk; the rest into the evening queue. There from day one.

### 11. Last seats

- A venue with a claimed event releases seats for tonight with a door price; the row and the pin badge show only when there are seats.

### 12. The help button

- A list of app users chosen in advance gets a push and a blinking dot on their map; no one else sees it. The emergency number 112 comes first; the person ends the alert; the location is shared for a limited time. Web push first (`sendPush`), a widget in the native app.

## Phase 4 — local everywhere

### 13. The whole country

- Places and events outside the ten regions (a country-wide region with a coarse map, or regions made from config), the places read past Supabase's 1,000-row cap, and OSM places in chunks under Overpass's usage policy (FUTURE.md → Data sources). Server and data work: it can run alongside phases 2 and 3.
- Built: a country-wide fallback region (`poland` in `config/regions.json`: `fallback: true`, a coarse outline, `defaultZoom` 9) that `regionAt` picks only where no city region holds a point, so submissions, new places and the web app work anywhere in the country; `/api/places` read in pages past the 1,000-row cap (migration 60); OSM places for the fallback in bbox tiles under Overpass's usage policy (`osm-places-country`). Its schedule is off (`enabled: false`) until the owner turns it on.

## Defaults chosen (owner to adjust)

The owner asked for all four phases to be built in one run (10 Dec 2026), with Claude's default answers to the open questions, to be adjusted after a review on phone previews. Each number or list is in config, so changing it is a config edit.

1. **No mockups.** Built straight in the web app, following DESIGN.md and the existing screens; a design pass comes after everything is built.
2. **On from the start:** the map, the list and search, the time line and reach rail, the event detail, save, "I'm going" and adding an event or place. **Offered later**, one offer per visit at most: groups and private events, Yesterday, deals at a chosen time, chains, the help button, followed artists, the atlas, the dice and the evening queue. Trigger: a number of app opens per feature, `onboarding.offers: [{feature, afterOpens}]` in `config/app.json` (3, 5, 8, 12, …). Each offer is a popup with "Try it" and "Not now" that says everything is in settings; every feature has a switch in settings from day one.
3. **"Reopen a similar event"** (Yesterday): its adder or organiser gets "Do it again", which opens the add form filled in from the ended event with a new date; everyone else gets the existing follow (artist or venue), to be told when it returns.
4. **Free plan:** `plans.account` in `config/plans.json`: `events.perMonth` 60, `private.perMonth` 30, `autofill.perMonth` 20. Group caps are abuse limits: `private.maxGroups` 100, `private.maxContacts` 2,000 and `private.maxInvitationsPerEvent` 2,000 in `config/app.json`. Premium keeps what costs money to run: photo and link reads in volume, alerts for new dates, sync.
5. **Early users:** premium with no end for every account created before `plans.earlyUsers.before` (`2027-03-01`, `config/plans.json`), worked out from the account's creation date: no data migration. The Premium sheet lists what premium adds and says early users keep it.
6. **Where inside:** optional floor (an integer; ground is 0), side (left, right or straight on from the stairs or lift), flat or room number and a short area note, and optionally the building's floor count, which sizes the drawing (else the floor does). The drawing is an SVG made in code. Limits in `inside` (`config/app.json`).
7. **Groups:** members are users or email addresses. Email-only members get the invitation once email can be sent (`email.provider`); until then the inviter shares a link. A group join link adds the person after they agree. Tags are free text. Limits in `private` (`config/app.json`).
8. **Two faces:** a switch in the top chrome between finding and hosting. The hosting face lists your events, places, groups and guests, with Add first; an empty area shows "nothing here yet" with Add.
9. **Deals:** a deal belongs to a place, with a label and weekly hours in `opening_hours` syntax. Anyone who may edit the place may add one, through the same log and moderation as place edits. It shows on the place card and the place's list row while it runs at the chosen time, and ahead of time ("Thu 17–19"); never a pin. Limits in `deals` (`config/app.json`).
10. **Repeat visits:** a second visit within `repeatVisit.withinHours` (4, `config/app.json`) starts one step wider on the reach rail, or one step later on the time line when the reach is already at its widest. Remembered on the device only.
11. **Chains:** an organiser, or the adder of the chain's events, creates the chain and adds events and places to it. A stop counts as visited when the person taps "I'm here" there. No stamps or perks yet. Limits in `chains` (`config/app.json`).
12. **Last seats:** a claimed event's organiser sets seats left and a door price for tonight. The row and the pin badge show only while seats > 0, before the event ends and on the night they were set. Limits in `lastSeats` (`config/app.json`).
13. **Help button:** a list of up to `help.maxPeople` (10) app users set up in settings. Pressing the button first offers to call `help.emergencyNumber` (112), then sends the alert: web push to the list and a blinking dot on their maps only. It ends on "I'm safe" or after `help.endAfterMinutes` (60, `config/app.json`). The location updates while it is on and is deleted when it ends. No alert to other guests or the public.
14. **Whole country:** a country-wide fallback region in `config/regions.json` for anything outside the ten regions, with a coarse map and the same local app; events and places outside the ten belong to it. The places read is paged past the 1,000-row cap. Ingest for the fallback is OSM places only, in chunks under Overpass's usage policy, and its schedule stays off until the owner turns it on.

## Built on 10 Dec 2026

Steps 1–12 were built in one run as stacked branches, each on the one before (step 1 on `purpose-and-plan`); step 13 is PR #93. Merge them in this order (#95 to #106, then #93); each PR's description lists what to check. Every branch had a review pass and its fixes; tests, typecheck and the build run in CI on the first push (they were not run locally). Previews run against the production database, so a branch's migrations go in before its preview is tested.

| Step                 | Branch                                                                     | Migration                          | Check on the phone preview                                                                                                                                                             |
| -------------------- | -------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Free plan          | `p1-free-plan` ([#95](https://github.com/PriamSinbob/Happow/pull/95))      | —                                  | An account made before 2027-03-01 shows premium; the Premium sheet lists what it adds                                                                                                  |
| 2 Where inside       | `p2-where-inside` ([#96](https://github.com/PriamSinbob/Happow/pull/96))   | —                                  | Add an event with a floor, side and flat: the drawing on its card; a basement draws below ground                                                                                       |
| 3 Groups             | `p3-groups` ([#97](https://github.com/PriamSinbob/Happow/pull/97))         | `20261210000040_groups.sql`        | Make a group with a member and an email, share its join link, invite the group to a private event                                                                                      |
| 4 Two faces          | `p4-two-faces` ([#98](https://github.com/PriamSinbob/Happow/pull/98))      | `20261210000041_my_places.sql`     | The finding/hosting switch at the top; the hosting face lists your events, places, groups and guests, Add first                                                                        |
| 5 Welcome and offers | `p5-onboarding` ([#99](https://github.com/PriamSinbob/Happow/pull/99))     | —                                  | A fresh browser gets the welcome; after a few opens one offer pops up; every feature has a switch in settings                                                                          |
| 6 Yesterday          | `p6-yesterday` ([#100](https://github.com/PriamSinbob/Happow/pull/100))    | —                                  | Drag the time line back: ended events show faded; your own ended event offers "Do it again"                                                                                            |
| 7 Deals              | `p7-deals-time` ([#101](https://github.com/PriamSinbob/Happow/pull/101))   | `20261210000042_deals.sql`         | Add a deal to a place: it shows on the card and row while it runs at the chosen time, and ahead ("Thu 17–19"); no pin                                                                  |
| 8 Repeat visits      | `p8-wider-visits` ([#102](https://github.com/PriamSinbob/Happow/pull/102)) | —                                  | Open the app twice within 4 hours: the second visit starts one step wider                                                                                                              |
| 9 Quick-view labels  | `p9-labels` ([#103](https://github.com/PriamSinbob/Happow/pull/103))       | —                                  | List rows and cards show free, family, age, length, step-free and pets labels, at most three on a row                                                                                  |
| 10 Chains            | `p10-chains` ([#104](https://github.com/PriamSinbob/Happow/pull/104))      | `20261210000043_chains.sql`        | In hosting, make a chain of two of your events and a place; open it: progress, next stop, "I'm here", "Rest into my evening"                                                           |
| 11 Last seats        | `p11-last-seats` ([#105](https://github.com/PriamSinbob/Happow/pull/105))  | `20261210000044_last_seats.sql`    | As a claimed organiser, set seats tonight: the ticket badge on the pin, the row and the card; 0 seats hides it                                                                         |
| 12 Help button       | `p12-help` ([#106](https://github.com/PriamSinbob/Happow/pull/106))        | `20261210000045_help.sql`          | Two accounts that have each other as contacts: pick the other in settings, press the red button, call 112 comes first; the other sees the blinking dot and the bar; "I'm safe" ends it |
| 13 Whole country     | `p13-country` ([#93](https://github.com/PriamSinbob/Happow/pull/93))       | `20261210000060_places_paging.sql` | A point outside the ten regions gets the country-wide map                                                                                                                              |

The defaults above live in: `config/plans.json` (`plans.account`, `plans.earlyUsers`), and in `config/app.json`: `onboarding.offers`, `inside`, `private`, `deals`, `repeatVisit`, `labels`, `chains`, `lastSeats`, `help`; the fallback region in `config/regions.json`. Feature switches and which features are built: `apps/web/src/features.ts`.

Left for later (noted in FUTURE.md or the PRs): deals have no place-list rows yet and are removed from the device that added them; a chain's stops come only from what the map has loaded; the help button has no native widget yet; new glyphs wait in LAUNCH.md §5.

## Alongside, for the owner

The launch list ([LAUNCH.md](LAUNCH.md)): the name and domain (they unblock email, the contact address and group addresses), the operator and legal texts, consent from sources, a separate database for previews.

## Open, for the owner

Answered for now by the defaults above (mockups, features on from the start and offers, "reopen a similar event"); the owner adjusts them after the review.

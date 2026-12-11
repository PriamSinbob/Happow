# Happow — architecture

Four Mermaid charts of the whole app. GitHub renders them; keep them in step with the code.

## Happow — whole system overview

Where everything runs and how data moves: config drives the Worker cron, the GitHub ingest job and the API; Supabase sits in the middle. Every client reads and writes through `/api` ([API.md](API.md)) and signs in with Supabase Auth; only the Worker and the ingest job touch the database.

Regions are the ten cities plus one country-wide fallback region (`fallback: true` in `config/regions.json`, with a coarse `outline`) that holds every point no city does: events and places outside the cities belong to it, and the clients use it there as the same local app. Its places come from OSM in bbox tiles (`osm-places-country`, adapter `osm-places-tiles`), a few tiles a run, off until the owner turns it on.

```mermaid
flowchart TB
  CFG[["config/*.json<br/>sources · regions · categories<br/>plans · map · seasons · theme"]]

  subgraph CF["Cloudflare Worker (happow)"]
    CRON["Cron trigger<br/>every 15 min"]
    SCHED{"Any source due?<br/>(source_run_latest)"}
    METRICS["Mondays:<br/>saveWeeklyMetrics"]
    ROLL["Hourly:<br/>services_roll_forward"]
    API["/api/* router<br/>packages/api"]
    CACHE[("Workers Cache<br/>/api/area 5–30 min<br/>events 1 min · config")]
    STATIC["Static assets<br/>apps/web/dist (web app)"]
  end

  subgraph GH["GitHub Actions"]
    INGEST["ingest.yml<br/>one job per due region<br/>pnpm ingest --region"]
    FALLBACK["Daily fallback cron 03:17"]
    MIGRATE["db-migrate.yml"]
    CI["ci.yml<br/>tests on fixtures"]
  end

  subgraph EXT["External sources"]
    TM["Ticketmaster API"]
    MU["Meetup GraphQL"]
    CRAWL["Crawl targets<br/>ebilet · wroclaw-go · nfm<br/>biletyna · mbp · uwr"]
    OSM["OpenStreetMap / Overpass<br/>venues · open places"]
    VS["Venue websites"]
    FEEDS["Account iCal feeds"]
    TH["Threads (off)"]
  end

  LLM["Claude Haiku<br/>LLM extraction fallback"]
  GEO["Nominatim geocoder"]
  DB[("Supabase Postgres<br/>events · raw payloads · venues<br/>submissions · reports · accounts<br/>plans · contributions · metrics")]

  USER(("Android / iOS app<br/>(own repositories)"))
  WEB(("Web: shared links,<br/>embeds, reference app"))
  MOD(("Moderator /<br/>Admin"))

  CFG --> SCHED
  CFG --> INGEST
  CFG --> API
  CRON --> SCHED
  CRON --> METRICS --> DB
  CRON --> ROLL --> DB
  SCHED -- "yes: workflow_dispatch<br/>(due regions)" --> INGEST
  FALLBACK --> INGEST
  EXT --> INGEST
  INGEST <--> LLM
  INGEST <--> GEO
  INGEST -- "upsert, dedup, flag missing" --> DB
  MIGRATE --> DB

  WEB -- "loads" --> STATIC
  WEB -- "/api, same as the apps" --> API
  USER -- "GET /api/config" --> CACHE
  USER -- "GET /api/area" --> CACHE
  CACHE -- "miss" --> API
  USER -- "submit · report · autofill<br/>sign-in · plans · route" --> API
  MOD -- "#/moderate · admin" --> API
  API <--> DB
  API <--> LLM
  API <--> GEO
```

## Ingestion pipeline (pnpm ingest)

What `pnpm ingest` does for each source (packages/ingest/src/run.ts).

```mermaid
flowchart TB
  START(["runIngest()"]) --> SYNC["store.syncConfig<br/>sources + regions from config"]
  SYNC --> LOOP{{"for each region × source<br/>plannedRuns(config)"}}
  LOOP --> FILT{"--source / --region<br/>filter matches?"}
  FILT -- no --> LOOP
  FILT -- yes --> KIND{"Adapter or job?"}
  KIND -- "none (seed, submissions)" --> LOOP
  KIND --> SEC{"Secrets present?"}
  SEC -- no --> SKIP1["recordSkip<br/>scheduler backs off 1 day"] --> LOOP
  SEC -- yes --> DUE{"isDue(schedule,<br/>lastSuccess) or --force"}
  DUE -- no --> LOOP
  DUE -- yes --> RUN["store.startRun → source_runs"]
  RUN --> JOBQ{"Venue / feed job?"}

  JOBQ -- "osm-venues · osm-places<br/>venue-probe · account-feeds" --> JOB["Job writes venues, places,<br/>site candidates, feed events"] --> FIN

  JOBQ -- "event adapter" --> FETCH["adapter.fetch(window)<br/>rate-limited HttpClient<br/>ticketmaster · meetup · crawler<br/>venue-sites · worship-services · threads"]
  FETCH --> EXTR{"Crawled page has<br/>schema.org JSON-LD?"}
  EXTR -- yes --> PARSE
  EXTR -- "no + llmFallback" --> LLM["Claude extraction<br/>(cached by content hash)"] --> PARSE
  PARSE["adapter.parse(raw)<br/>dedupe by externalId"] --> DV["Default venue for<br/>single-venue sources"]
  DV --> GEOQ{"Has coordinates?"}
  GEOQ -- no --> GEO["Geocode address<br/>coarse hit lowers confidence"] --> CONF
  GEOQ -- yes --> CONF["scoreConfidence<br/>trust · end · venue"]
  CONF --> NORM["normalize → Event model<br/>H3 cell, category, duration"]
  NORM --> REJ{"Valid?"}
  REJ -- no --> REJC["count rejected reason"]
  REJ -- yes --> APPLY["store.apply"]
  APPLY --> RAW["Save raw payloads"]
  APPLY --> DEDUP{"Same H3 cell + start ±30 min<br/>+ similar title?"}
  DEDUP -- yes --> MERGE["Merge; highest-trust<br/>source stays primary"]
  DEDUP -- no --> INS["Insert / update event"]
  APPLY --> LOWC{"confidence < min?"}
  LOWC -- yes --> QUEUE["Moderation queue"]
  APPLY --> MISS["completeListing sources:<br/>missing N runs → possibly cancelled"]
  MERGE --> FIN
  INS --> FIN
  QUEUE --> FIN
  MISS --> FIN
  FIN["finishRun ok / failed<br/>+ stats"] --> LOOP
```

## API request routing (/api/\*)

How the Worker routes /api/\* (packages/api/src/handler.ts builds what the routes share and sends each request to its feature module), including submission → moderation → reward. Response shapes and error codes that the server and the app both name live in packages/core/src/wire.ts.

```mermaid
flowchart LR
  REQ(["Request /api/..."]) --> R{"route head"}
  R -- "GET config" --> CONF2["Client config<br/>public, cached"]
  R -- "GET events/:id · POST events/lookup<br/>events/updates · credit · district-goal" --> EVR["Public event reads<br/>events_public, updates"]
  R -- "GET area" --> AREA["events_area RPC<br/>grid-snapped key, ETag,<br/>public cache 5 / 30 min<br/>range: 14 days · future"]
  R -- "GET places" --> PLACES["places_area RPC<br/>same grid key, ETag,<br/>corrections applied,<br/>public cache 30 min"]
  R -- "GET places/unknown" --> UNK["places_unknown RPC<br/>no hours: hollow pins"]
  R -- "POST autofill" --> AF["Sign-in + monthly allowance<br/>fetchPage → JSON-LD<br/>→ LLM (daily cap) → prefills"]
  R -- "POST autofill/photo" --> AFP["Poster photo → LLM prefill"]
  R -- "POST places/photo" --> PPH["Door photo → LLM place prefill<br/>+ marks, pass for no account"]
  R -- "POST geocode" --> GC["Address → point in region"]
  R -- "POST submissions" --> SUB["Validate category, bbox, dates<br/>weekly repeat → series<br/>quota · trusted account?"]
  R -- "POST reports" --> REP["report_event<br/>1 per device per day"]
  R -- "POST thanks / counts" --> CON["Contributions:<br/>thanks, attendance counts"]
  R -- "POST route" --> ROUTE["Walking route provider<br/>rate-limited, else straight line"]
  R -- "moderation/*" --> MOD["Moderator role required<br/>queue · approve / reject<br/>series · trusted · reports"]
  R -- "auth/*" --> AUTH["Sign-in: code request,<br/>waiting account at once,<br/>activation folds it in"]
  R -- "me/*" --> ME["Profile, plan, usage,<br/>saved, contributions, feeds"]
  R -- "admin/*" --> ADM["Grants, sources,<br/>feed review"]
  R -- "search · follows" --> FOL["Search, followed<br/>performers' dates"]
  R -- "events · posts · claims" --> ORG["Organiser claims,<br/>updates, own events"]
  R -- "private · invitations<br/>contacts · friends" --> PRIV["Private events<br/>and contacts"]
  R -- "GET ingest/status" --> IST["Last source runs"]
  R -- other --> E404["404 not_found"]

  SUB --> PUB{"publishBeforeModeration<br/>or trusted?"}
  PUB -- yes --> LIVE["Published now<br/>(trusted → reward)"]
  PUB -- no --> PEND["Pending → moderation queue"]
  MOD -- approve --> AWARD["Event live + award reward"]
  MOD -- "report: hide" --> REVOKE["Hide event,<br/>revoke reward"]
  MOD -- "report: cancel" --> CANC["Mark cancelled"]

  EVR & AREA & PLACES & AF & SUB & REP & CON & MOD & ME & ADM & FOL & ORG & PRIV & IST --> DB[("Supabase<br/>service-role RPCs")]
```

## Web app user journey (apps/web)

What a person can do in the web app, the reference for the native apps ([NATIVE.md](NATIVE.md)) (apps/web/src/App.tsx, hash routes in useHashRoute.ts).

```mermaid
flowchart TB
  OPEN(["Open app"]) --> REPO{"Supabase env set?"}
  REPO -- yes --> AREAR["AreaEventRepository<br/>/api/area · /api/events"]
  REPO -- no --> SEED["Static seed file<br/>data/seed/*.json"]
  AREAR --> HOME
  SEED --> HOME
  OPEN --> LOC["Geolocation /<br/>live location"] --> HOME
  HOME["Home: Map, list + search overlay<br/>shared filter state"]
  HOME --> F["Filters: time line (today · 14 days · future)<br/>radius rail 100 m–25 km<br/>categories · price · My plans"]
  F --> HOME
  HOME --> EMPTY{"Anything in radius?"}
  EMPTY -- no --> GUIDE["Guidance: nearest + busiest<br/>expand radius / take me there"]
  EMPTY -- yes --> PINS["Pins, edge chevrons,<br/>hotspot, timeline"]
  HOME --> OPENP["Open places today<br/>GET /api/places (or seed)<br/>open now from opening hours"]
  OPENP --> PCARD["Place card: open until,<br/>time left, Google Maps"]
  HOME --> SET["Settings sheet<br/>language PL/EN, theme"]
  HOME --> ACC["Account: sign in, plan,<br/>premium, feeds, contributions"]
  PINS --> DET["#/e/:id Event detail"]
  GUIDE --> GO
  DET --> GO["#/go/:id Going there<br/>walking route"]
  DET --> ACT["Save · share · add to calendar (.ics)<br/>report wrong/cancelled · I'm going"]
  PINS --> UPD["Unseen update: red ! on pin and row,<br/>newest updates on the card"]
  UPD --> DET
  DET --> AGAIN["Add again (#/add?again)"]
  HOME -- "add pill on the map" --> ADD["#/add Add event"]
  AGAIN --> ADD
  ADD --> PASTE{"Paste URL / photo?"}
  PASTE -- yes --> AUTOF["/api/autofill → prefilled form"]
  PASTE -- no --> MAN["Manual form<br/>pin or address, weekly repeat"]
  AUTOF --> SUBMIT["POST /api/submissions"]
  MAN --> SUBMIT
  SUBMIT --> THANK["Published or pending<br/>thanks · first-place badge"]
  ACC --> MODR["#/moderate (moderators)"]
  HOME --> ABOUT["#/about · coverage"]
```

## Data added in PLAN.md phases 1–4

What the build of [PLAN.md](PLAN.md) added to the database, step by step. Every table is reached only through service-role RPCs, like the rest.

| Step                | Table or field                            | What                                                                                                                                                                                                                                                                                                                              |
| ------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Free plan         | none                                      | Early users are worked out from `auth.users.created_at` and `plans.earlyUsers`: nothing stored                                                                                                                                                                                                                                    |
| 2 Where inside      | `events.rules.inside` (jsonb key)         | Floor, side, flat, note and floor count; the API lifts it to the row's `inside`, so no reader changed                                                                                                                                                                                                                             |
| 3 Groups            | `contact_groups.tags`, `.join_token`      | Free-text tags; the live join link (`/g/<token>`)                                                                                                                                                                                                                                                                                 |
| 3 Groups            | `contact_group_emails`                    | A group's members known only by address, until they join                                                                                                                                                                                                                                                                          |
| 3 Groups            | `event_groups`                            | Private events shared with a whole group: later members are invited as they join, and members see the group's events                                                                                                                                                                                                              |
| 4 Two faces         | none (`my_places` reads `place_log`)      | The hosting face lists the places you added or edited, newest first                                                                                                                                                                                                                                                               |
| 5 Welcome           | none (on the device: `happow:onboarding`) | Feature switches, app opens, offers made and the welcome; a device with older Happow data keeps everything on                                                                                                                                                                                                                     |
| 6 Yesterday         | none                                      | Reads the events kept after they end (`/api/area?past=1`); "Do it again" reuses add-again                                                                                                                                                                                                                                         |
| 7 Deals             | `place_deals`                             | A place's deals: label, weekly hours (opening_hours syntax), adder, removal; adds and removals go to `place_log`                                                                                                                                                                                                                  |
| 8 Repeat visits     | none (on the device: `happow:visit`)      | The last visit's time; the reach is the remembered `happow:radius`                                                                                                                                                                                                                                                                |
| 9 Quick-view labels | none                                      | Wordless marks on rows and cards from fields events already carry (`labels` in config: order, how many fit a row)                                                                                                                                                                                                                 |
| 10 Chains           | `chains`, `chain_stops`                   | A named route of events and places in order, by its creator; visited stops stay on the device (`happow:chains.visited`)                                                                                                                                                                                                           |
| 11 Last seats       | `last_seats`                              | Seats left tonight and the door price of a claimed event, set by its organiser                                                                                                                                                                                                                                                    |
| 12 Help button      | `help_people`, `help_alerts`              | Who a person alerts (mutual contacts, at most `help.maxPeople`); the alert on now with its location, deleted on "I'm safe" or when it runs out (the cron job's `help_purge`, also when nobody looks)                                                                                                                              |
| 12 Help photo       | `help_photos`                             | One small selfie per person (bytes in the row, at most `help.photo.maxBytes`): shown to the help list from the alert's start until `help.photo.afterEndHours` after its end (`shown_until`), deleted at `keep_until` (`help.photo.keepHours` after it was taken, never before `shown_until`) by the cron job's `help_photo_purge` |

/**
 * The help button (PLAN.md step 12): only mutual contacts make the list, the alert reaches their
 * push subscriptions and their watch, the location is deleted when it ends. Writes to
 * auth.users, so local or CI only.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { local, sqlFn, tag, url } from './dbtest';

describe.skipIf(!url || !local)('the help button in Postgres', () => {
  const db = new pg.Client({ connectionString: url });
  const fn = sqlFn(db);
  let ala = '';
  let ola = '';
  let eve = '';

  beforeAll(async () => {
    await db.connect();
    await db.query('set search_path = public, extensions');
    const user = async (name: string) =>
      (
        await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [
          `${name}-${tag}@example.org`,
        ])
      ).rows[0]!.id;
    ala = await user('ala');
    ola = await user('ola');
    eve = await user('eve');
    // Ala and Ola have each other; Ala has Eve, but Eve not Ala.
    await db.query('insert into contacts (owner, contact) values ($1, $2), ($2, $1), ($1, $3)', [
      ala,
      ola,
      eve,
    ]);
    await db.query(
      `insert into push_subscriptions (endpoint, p256dh, auth, device_hash, user_id)
       values ($1, $2, $3, $4, $5)`,
      [`https://push.example/${tag}`, 'p'.repeat(60), 'a'.repeat(20), `dev-${tag}`, ola],
    );
  });

  afterAll(async () => {
    await db.query('delete from push_subscriptions where endpoint = $1', [
      `https://push.example/${tag}`,
    ]);
    await db.query('delete from auth.users where id = any($1)', [[ala, ola, eve]]);
    await db.end();
  });

  it('keeps only mutual contacts, alerts them, and deletes the alert at the end', async () => {
    await expect(fn('help_start($1, null, null, 60)', [ala])).rejects.toMatchObject({
      code: 'HQ020',
    });
    await expect(fn('help_people_set($1, $2::uuid[], 1)', [ala, [ola, eve]])).rejects.toMatchObject(
      { code: 'HQ019' },
    );
    const people = await fn<{ id: string }[]>('help_people_set($1, $2::uuid[], 10)', [
      ala,
      [ola, eve],
    ]);
    expect(people.map((p) => p.id)).toEqual([ola]);
    const started = await fn<{ subscriptions: unknown[] }>('help_start($1, 51.1, 17.03, 60)', [
      ala,
    ]);
    expect(started.subscriptions).toHaveLength(1);
    expect(await fn('help_locate($1, 51.2, 17.1)', [ala])).toBe(true);
    const seen = await fn<{ id: string; lat: number }[]>('help_watch($1)', [ola]);
    expect(seen).toEqual([expect.objectContaining({ id: ala, lat: 51.2 })]);
    expect(await fn<unknown[]>('help_watch($1)', [eve])).toEqual([]);
    expect(await fn('help_end($1)', [ala])).toBe(true);
    expect(await fn<unknown[]>('help_watch($1)', [ola])).toEqual([]);
    expect(await fn('help_locate($1, 51.2, 17.1)', [ala])).toBe(false);
    // One that ran out is deleted by the cron job's purge.
    await fn('help_start($1, 51.1, 17.03, 60)', [ala]);
    await db.query(
      "update help_alerts set ends_at = now() - interval '1 minute' where user_id = $1",
      [ala],
    );
    expect(await fn<number>('help_purge()')).toBeGreaterThanOrEqual(1);
    expect((await db.query('select 1 from help_alerts where user_id = $1', [ala])).rowCount).toBe(
      0,
    );
    const exported = await fn<{ help: { people: unknown[]; alert: unknown } }>(
      'account_export($1)',
      [ala],
    );
    expect(exported.help.people).toHaveLength(1);
    expect(exported.help.alert).toBeNull();
  });

  it('shows the help photo only to the list, only while shown, and deletes it in time', async () => {
    await fn('help_people_set($1, $2::uuid[], 10)', [ala, [ola]]);
    const image = Buffer.from('a small selfie').toString('base64');
    const saved = await fn<{ takenAt: string; keptUntil: string }>(
      "help_photo_set($1, $2, 'image/webp', 24)",
      [ala, image],
    );
    expect(Date.parse(saved.keptUntil) - Date.parse(saved.takenAt)).toBeGreaterThan(23 * 3600_000);
    // Your own always; the list not until an alert shows it; never anyone else.
    expect(await fn<{ image: string }>('help_photo_for($1, $1)', [ala])).toMatchObject({ image });
    expect(await fn('help_photo_for($1, $2)', [ola, ala])).toBeNull();
    expect(await fn<unknown[]>('help_photos_watch($1)', [ola])).toEqual([]);
    await fn("help_photo_show($1, now() + interval '2 hours')", [ala]);
    expect(await fn<{ image: string }>('help_photo_for($1, $2)', [ola, ala])).toMatchObject({
      image,
      mediaType: 'image/webp',
    });
    expect(await fn('help_photo_for($1, $2)', [eve, ala])).toBeNull();
    expect(await fn<{ id: string }[]>('help_photos_watch($1)', [ola])).toEqual([
      expect.objectContaining({ id: ala }),
    ]);
    // Shown past its own 24 h: kept as long as it is shown, then purged.
    await fn("help_photo_show($1, now() + interval '30 hours')", [ala]);
    const kept = await fn<{ keptUntil: string }>('help_photo_get($1)', [ala]);
    expect(Date.parse(kept.keptUntil)).toBeGreaterThan(Date.now() + 29 * 3600_000);
    await db.query(
      "update help_photos set shown_until = now() - interval '1 minute', keep_until = now() - interval '1 minute' where user_id = $1",
      [ala],
    );
    expect(await fn('help_photo_for($1, $2)', [ola, ala])).toBeNull();
    expect(await fn<number>('help_photo_purge()')).toBeGreaterThanOrEqual(1);
    expect(await fn('help_photo_get($1)', [ala])).toBeNull();
    await fn("help_photo_set($1, $2, 'image/jpeg', 24)", [ala, image]);
    expect(await fn('help_photo_delete($1)', [ala])).toBe(true);
    expect((await fn<{ helpPhoto: unknown }>('account_export($1)', [ala])).helpPhoto).toBeNull();
  });
});

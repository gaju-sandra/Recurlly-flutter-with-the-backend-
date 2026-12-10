import { api, createSubscription, createUser, resetDatabase, startServer, stopServer } from './helpers.js';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { addDays, today } from '../src/lib/dates.js';

before(startServer);
after(stopServer);
beforeEach(resetDatabase);

// A start date in the future is also the next charge date, which makes "due in N days" easy to set up.
const inDays = (n: number) => addDays(today(), n);

describe('creating and editing subscriptions', () => {
  it('creates one with defaults and calculated renewal fields', async () => {
    const user = await createUser();
    const sub = await createSubscription(user, { start_date: inDays(5) });
    assert.equal(sub.currency.trim(), 'USD');
    assert.equal(sub.next_renewal_date, inDays(5));
    assert.equal(sub.days_left, 5);
  });

  it('explains every invalid field at once', async () => {
    const user = await createUser();
    const res = await api('POST', '/subscriptions', {
      user_id: user,
      name: '',
      price_cents: 12.5,
      frequency: 'daily',
      status: 'active',
      start_date: '2026-02-30',
      color: 'red',
    });
    assert.equal(res.status, 400);
    const fields = res.body.issues.map((i: { field: string }) => i.field).sort();
    assert.deepEqual(fields, ['color', 'frequency', 'name', 'price_cents', 'start_date']);
  });

  it('rejects an unknown user', async () => {
    const res = await api('POST', '/subscriptions', {
      user_id: 99, name: 'X', price_cents: 100, frequency: 'monthly', status: 'active', start_date: '2026-01-01',
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /user_id/);
  });

  it('paused subscriptions have no renewal date', async () => {
    const user = await createUser();
    const sub = await createSubscription(user);
    const res = await api('PATCH', `/subscriptions/${sub.id}`, { status: 'paused' });
    assert.equal(res.status, 200);
    assert.equal(res.body.next_renewal_date, null);
    assert.equal(res.body.days_left, null);
  });

  it('a trial is first charged when it ends', async () => {
    const user = await createUser();
    const sub = await createSubscription(user, { status: 'trial', start_date: inDays(-10), trial_ends_at: inDays(4) });
    assert.equal(sub.next_renewal_date, inDays(4));
  });

  it('PATCH 404s and rejects bad values', async () => {
    const user = await createUser();
    const sub = await createSubscription(user);
    assert.equal((await api('PATCH', '/subscriptions/999', { name: 'X' })).status, 404);
    assert.equal((await api('PATCH', `/subscriptions/${sub.id}`, { status: 'nope' })).status, 400);
    assert.equal((await api('PATCH', `/subscriptions/${sub.id}`, {})).status, 400);
  });

  it('deletes', async () => {
    const user = await createUser();
    const sub = await createSubscription(user);
    assert.equal((await api('DELETE', `/subscriptions/${sub.id}`)).status, 200);
    assert.equal((await api('DELETE', `/subscriptions/${sub.id}`)).status, 404);
  });
});

describe('listing, filtering and sorting', () => {
  async function seed() {
    const sandra = await createUser('sandra@example.com');
    const other = await createUser('other@example.com');
    await createSubscription(sandra, { name: 'Netflix', price_cents: 1799, category: 'Entertainment', start_date: inDays(9) });
    await createSubscription(sandra, { name: 'Spotify', price_cents: 999, category: 'Music', start_date: inDays(2) });
    await createSubscription(sandra, { name: 'Strava', price_cents: 1199, category: 'Fitness', status: 'paused' });
    await createSubscription(other, { name: 'Notion', price_cents: 800, category: 'Productivity' });
    return sandra;
  }
  const names = (body: { name: string }[]) => body.map((s) => s.name);

  it('filters by user and status', async () => {
    const sandra = await seed();
    assert.deepEqual(names((await api('GET', `/subscriptions?user_id=${sandra}`)).body), ['Netflix', 'Spotify', 'Strava']);
    assert.deepEqual(names((await api('GET', `/subscriptions?user_id=${sandra}&status=paused`)).body), ['Strava']);
    assert.equal((await api('GET', '/subscriptions?status=active,paused')).body.length, 4);
  });

  it('searches name and category, case-insensitive', async () => {
    await seed();
    assert.deepEqual(names((await api('GET', '/subscriptions?q=NET')).body), ['Netflix']);
    assert.deepEqual(names((await api('GET', '/subscriptions?q=music')).body), ['Spotify']);
    assert.deepEqual(names((await api('GET', '/subscriptions?category=fitness')).body), ['Strava']);
  });

  it('sorts by price and by next renewal (non-renewing last)', async () => {
    const sandra = await seed();
    assert.deepEqual(
      names((await api('GET', `/subscriptions?user_id=${sandra}&sort=price&order=desc`)).body),
      ['Netflix', 'Strava', 'Spotify'],
    );
    assert.deepEqual(
      names((await api('GET', `/subscriptions?user_id=${sandra}&sort=next_renewal`)).body),
      ['Spotify', 'Netflix', 'Strava'],
    );
  });

  it('rejects bad filter values', async () => {
    assert.equal((await api('GET', '/subscriptions?status=foo')).status, 400);
    assert.equal((await api('GET', '/subscriptions?sort=size')).status, 400);
  });
});

describe('upcoming', () => {
  it('lists charges in the window, soonest first, including trials', async () => {
    const user = await createUser();
    await createSubscription(user, { name: 'Later', start_date: inDays(20) });
    await createSubscription(user, { name: 'Soon', start_date: inDays(3) });
    await createSubscription(user, { name: 'Today', start_date: inDays(0) });
    await createSubscription(user, { name: 'Trial', status: 'trial', start_date: inDays(-5), trial_ends_at: inDays(6) });
    await createSubscription(user, { name: 'Paused', status: 'paused', start_date: inDays(1) });

    const res = await api('GET', `/subscriptions/upcoming?user_id=${user}&days=7`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.map((u: { name: string }) => u.name), ['Today', 'Soon', 'Trial']);
    assert.deepEqual(res.body.map((u: { days_left: number }) => u.days_left), [0, 3, 6]);
    assert.equal(res.body[1].paid, false);

    assert.equal((await api('GET', `/subscriptions/upcoming?user_id=${user}&days=30`)).body.length, 4);
  });
});

describe('payments', () => {
  it('marks the next charge as paid, refuses duplicates, lists and undoes', async () => {
    const user = await createUser();
    const sub = await createSubscription(user, { start_date: inDays(3) });

    const paid = await api('POST', `/subscriptions/${sub.id}/payments`, {});
    assert.equal(paid.status, 201);
    assert.equal(paid.body.due_date, inDays(3));
    assert.equal(paid.body.amount_cents, 1799);
    assert.equal(paid.body.currency, 'USD');

    assert.equal((await api('POST', `/subscriptions/${sub.id}/payments`, {})).status, 409);

    const upcoming = await api('GET', `/subscriptions/upcoming?user_id=${user}`);
    assert.equal(upcoming.body[0].paid, true);

    const list = await api('GET', `/subscriptions/${sub.id}/payments`);
    assert.equal(list.body.length, 1);

    assert.equal((await api('DELETE', `/payments/${paid.body.id}`)).status, 200);
    assert.equal((await api('GET', `/subscriptions/${sub.id}/payments`)).body.length, 0);
    assert.equal((await api('DELETE', `/payments/${paid.body.id}`)).status, 404);
  });

  it('needs a due_date for a paused subscription', async () => {
    const user = await createUser();
    const sub = await createSubscription(user, { status: 'paused' });
    assert.equal((await api('POST', `/subscriptions/${sub.id}/payments`, {})).status, 400);
    const res = await api('POST', `/subscriptions/${sub.id}/payments`, { due_date: '2026-11-15', amount_cents: 1500 });
    assert.equal(res.status, 201);
    assert.equal(res.body.amount_cents, 1500);
  });
});

describe('price history', () => {
  it('records price changes with the percent difference', async () => {
    const user = await createUser();
    const sub = await createSubscription(user, { price_cents: 1000 });
    await api('PATCH', `/subscriptions/${sub.id}`, { name: 'Renamed' }); // not a price change
    await api('PATCH', `/subscriptions/${sub.id}`, { price_cents: 1250 });

    const res = await api('GET', `/subscriptions/${sub.id}/price-history`);
    assert.equal(res.status, 200);
    assert.equal(res.body.current_price_cents, 1250);
    assert.equal(res.body.changes.length, 1);
    assert.equal(res.body.changes[0].old_price_cents, 1000);
    assert.equal(res.body.changes[0].change_percent, 25);
  });
});

describe('brands', () => {
  it('searches by name, names starting with the text first', async () => {
    const res = await api('GET', '/brands?q=net');
    assert.equal(res.body[0].name, 'Netflix');
    assert.equal(res.body[0].color, '#e50914');
    const music = await api('GET', '/brands?category=music');
    assert.ok(music.body.length > 0 && music.body.every((b: { category: string }) => b.category === 'Music'));
    assert.ok((await api('GET', '/brands/categories')).body.includes('AI Tools'));
  });
});

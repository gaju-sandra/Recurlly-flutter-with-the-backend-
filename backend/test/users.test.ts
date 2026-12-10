import { api, createSubscription, createUser, resetDatabase, startServer, stopServer } from './helpers.js';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

before(startServer);
after(stopServer);
beforeEach(resetDatabase);

describe('health', () => {
  it('answers ok', async () => {
    const res = await api('GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
  });

  it('answers 404 for unknown routes', async () => {
    const res = await api('GET', '/nope');
    assert.equal(res.status, 404);
  });
});

describe('users', () => {
  it('creates a user without exposing the password', async () => {
    const res = await api('POST', '/users', { email: 'Sandra@Example.com', password: 'secret123', name: 'Sandra' });
    assert.equal(res.status, 201);
    assert.equal(res.body.id, 1);
    assert.equal(res.body.email, 'sandra@example.com');
    assert.equal(res.body.password_hash, undefined);
  });

  it('rejects a bad email and a short password, naming both fields', async () => {
    const res = await api('POST', '/users', { email: 'not-an-email', password: '123' });
    assert.equal(res.status, 400);
    const fields = res.body.issues.map((i: { field: string }) => i.field);
    assert.deepEqual(fields.sort(), ['email', 'password']);
  });

  it('rejects a duplicate email', async () => {
    await createUser('a@example.com');
    const res = await api('POST', '/users', { email: 'a@example.com', password: 'secret123' });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /already exists/);
  });

  it('gets, updates and 404s', async () => {
    const id = await createUser();
    assert.equal((await api('GET', `/users/${id}`)).body.name, 'Sandra');
    const patched = await api('PATCH', `/users/${id}`, { name: 'Gaju' });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.name, 'Gaju');
    assert.equal((await api('GET', '/users/999')).status, 404);
    assert.equal((await api('GET', '/users/abc')).status, 400);
  });

  it('rejects an empty PATCH', async () => {
    const id = await createUser();
    const res = await api('PATCH', `/users/${id}`, {});
    assert.equal(res.status, 400);
  });

  it('deleting a user deletes their subscriptions', async () => {
    const id = await createUser();
    const sub = await createSubscription(id);
    const res = await api('DELETE', `/users/${id}`);
    assert.equal(res.status, 200);
    assert.equal((await api('GET', `/subscriptions/${sub.id}`)).status, 404);
  });
});

describe('settings', () => {
  it('returns defaults for a new user', async () => {
    const id = await createUser();
    const res = await api('GET', `/users/${id}/settings`);
    assert.deepEqual(res.body, {
      reminder_days_before: 2,
      reminder_emails: true,
      monthly_budget_cents: null,
      home_currency: 'USD',
    });
  });

  it('saves changes, and null removes the budget', async () => {
    const id = await createUser();
    let res = await api('PATCH', `/users/${id}/settings`, {
      reminder_days_before: 3,
      monthly_budget_cents: 15000,
      home_currency: 'rwf',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.reminder_days_before, 3);
    assert.equal(res.body.monthly_budget_cents, 15000);
    assert.equal(res.body.home_currency, 'RWF');

    res = await api('PATCH', `/users/${id}/settings`, { monthly_budget_cents: null });
    assert.equal(res.body.monthly_budget_cents, null);
    assert.equal((await api('GET', `/users/${id}/settings`)).body.reminder_days_before, 3);
  });

  it('rejects invalid settings', async () => {
    const id = await createUser();
    const res = await api('PATCH', `/users/${id}/settings`, { reminder_days_before: 99, reminder_emails: 'yes' });
    assert.equal(res.status, 400);
    assert.equal(res.body.issues.length, 2);
  });

  it('404s for a missing user', async () => {
    assert.equal((await api('GET', '/users/42/settings')).status, 404);
    assert.equal((await api('PATCH', '/users/42/settings', { reminder_emails: false })).status, 404);
  });
});

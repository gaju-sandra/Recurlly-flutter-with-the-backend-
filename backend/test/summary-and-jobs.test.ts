import { api, createSubscription, createUser, outbox, resetDatabase, startServer, stopServer } from './helpers.js';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { runBudgetAlerts } from '../src/jobs/budget-alerts.js';
import { runRenewalReminders } from '../src/jobs/renewal-reminders.js';
import { addDays, today } from '../src/lib/dates.js';

before(startServer);
after(stopServer);
beforeEach(resetDatabase);

const inDays = (n: number) => addDays(today(), n);

describe('summary', () => {
  it('adds monthly equivalents per currency, by category, with the next payment', async () => {
    const user = await createUser();
    await createSubscription(user, { name: 'Gym', price_cents: 1200, frequency: 'weekly', category: 'Fitness', start_date: inDays(4) }); // 1200*52/12 = 5200
    await createSubscription(user, { name: 'Duolingo', price_cents: 12000, frequency: 'yearly', category: 'Education', start_date: inDays(40) }); // 1000
    await createSubscription(user, { name: 'Netflix', price_cents: 1800, category: 'Entertainment', start_date: inDays(2) }); // 1800
    await createSubscription(user, { name: 'Paused', price_cents: 5000, status: 'paused' }); // not counted
    await createSubscription(user, { name: 'Local', price_cents: 500000, currency: 'RWF', category: 'Entertainment', start_date: inDays(9) });

    const res = await api('GET', `/users/${user}/summary`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.counts, { active: 4, trial: 0, paused: 1, cancelled: 0, total: 5 });

    const [usd, rwf] = res.body.totals;
    assert.equal(usd.currency, 'USD'); // home currency first
    assert.equal(usd.monthly_cents, 8000);
    assert.equal(usd.yearly_cents, 96000);
    assert.deepEqual(usd.by_category[0], { category: 'Fitness', monthly_cents: 5200, share_percent: 65 });
    assert.equal(rwf.currency, 'RWF');
    assert.equal(rwf.monthly_cents, 500000);

    assert.equal(res.body.next_payment.name, 'Netflix');
    assert.equal(res.body.next_payment.days_left, 2);
    assert.equal(res.body.budget, null);
  });

  it('reports the budget in the home currency', async () => {
    const user = await createUser();
    await createSubscription(user, { price_cents: 9000 });
    await api('PATCH', `/users/${user}/settings`, { monthly_budget_cents: 6000 });
    const { budget } = (await api('GET', `/users/${user}/summary`)).body;
    assert.deepEqual(budget, {
      currency: 'USD', limit_cents: 6000, spent_cents: 9000, remaining_cents: -3000, used_percent: 150, over_budget: true,
    });
  });

  it('404s for a missing user', async () => {
    assert.equal((await api('GET', '/users/5/summary')).status, 404);
  });
});

describe('renewal reminders', () => {
  it('emails 2 days before a renewal and before a trial ends, once only', async () => {
    const user = await createUser();
    await createSubscription(user, { name: 'Spotify', price_cents: 999, start_date: inDays(2) });
    await createSubscription(user, { name: 'Figma', status: 'trial', start_date: inDays(-5), trial_ends_at: inDays(2) });
    await createSubscription(user, { name: 'Later', start_date: inDays(5) });
    await createSubscription(user, { name: 'Paused', status: 'paused', start_date: inDays(2) });

    const first = await runRenewalReminders();
    assert.deepEqual(first.sent.map((s) => `${s.name}:${s.kind}`).sort(), ['Figma:trial_end', 'Spotify:renewal']);
    assert.equal(outbox.length, 2);
    assert.ok(outbox.some((e) => e.subject === 'Spotify renews in 2 days: $9.99'));
    assert.equal(outbox[0].to, 'sandra@example.com');

    const second = await runRenewalReminders();
    assert.equal(second.sent.length, 0);
  });

  it('follows each user\'s reminder settings', async () => {
    const early = await createUser('early@example.com');
    const off = await createUser('off@example.com');
    await api('PATCH', `/users/${early}/settings`, { reminder_days_before: 5 });
    await api('PATCH', `/users/${off}/settings`, { reminder_emails: false });
    await createSubscription(early, { name: 'In5', start_date: inDays(5) });
    await createSubscription(early, { name: 'In2', start_date: inDays(2) });
    await createSubscription(off, { name: 'Muted', start_date: inDays(2) });

    const result = await runRenewalReminders();
    assert.deepEqual(result.sent.map((s) => s.name), ['In5']);
    assert.match(outbox[0].subject, /in 5 days/);
  });

  it('escapes names in the HTML email', async () => {
    const user = await createUser();
    await createSubscription(user, { name: '<b>Evil</b>', start_date: inDays(2) });
    await runRenewalReminders();
    assert.ok(!outbox[0].html.includes('<b>Evil</b>'));
    assert.ok(outbox[0].html.includes('&lt;b&gt;Evil&lt;/b&gt;'));
  });
});

describe('budget alerts', () => {
  it('emails once per month when over budget, never without a budget or with emails off', async () => {
    const over = await createUser('over@example.com');
    const under = await createUser('under@example.com');
    const muted = await createUser('muted@example.com');
    const noBudget = await createUser('nobudget@example.com');
    for (const u of [over, under, muted, noBudget]) await createSubscription(u, { price_cents: 10000 });
    await api('PATCH', `/users/${over}/settings`, { monthly_budget_cents: 8000 });
    await api('PATCH', `/users/${under}/settings`, { monthly_budget_cents: 20000 });
    await api('PATCH', `/users/${muted}/settings`, { monthly_budget_cents: 5000, reminder_emails: false });

    const first = await runBudgetAlerts();
    assert.deepEqual(first.sent.map((s) => s.to), ['over@example.com']);
    assert.equal(outbox[0].subject, "You're $20.00 over your monthly budget");

    assert.equal((await runBudgetAlerts()).sent.length, 0); // same month: no second email
    assert.equal((await runBudgetAlerts(addDays(today(), 40))).sent.length, 1); // a later month: emails again
  });
});

describe('POST /reminders/run', () => {
  it('runs both checks and validates the date', async () => {
    const res = await api('POST', '/reminders/run', {});
    assert.equal(res.status, 200);
    assert.ok('renewals' in res.body && 'budget_alerts' in res.body);
    assert.equal((await api('POST', '/reminders/run', { date: '12/12' })).status, 400);
  });
});

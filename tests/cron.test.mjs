import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';

const WRANGLER = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const CRONS = WRANGLER.split(/^crons = \[/m)[1].split(/^\]/m)[0].match(/"[^"]+"/g)
  .map((cron) => cron.slice(1, -1));

const NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/** The days a field of a Cloudflare cron stands for, as getUTCDay() counts them. There 1 is Sunday. */
function cloudflareDays(field) {
  if (field === '*') return [0, 1, 2, 3, 4, 5, 6];
  const named = NAMES.indexOf(field.toUpperCase());
  const day = named >= 0 ? named : Number(field) - 1;
  assert.ok(Number.isInteger(day) && day >= 0 && day <= 6, `this test cannot read the day ${field}`);
  return [day];
}

/** Runs the cron handler at one moment and returns the SQL it prepared. */
async function run(cron, time) {
  const sql = [];
  const statement = {
    bind: () => statement,
    all: async () => ({ results: [] }),
    first: async () => null,
    run: async () => ({ meta: { last_row_id: 1, changes: 0 } }),
  };
  const fetcher = { fetch: async () => Response.json({ ok: true }) };
  const env = {
    DB: { prepare: (text) => { sql.push(text); return statement; }, batch: async () => [] },
    CACHE: { get: async () => null, put: async () => {} },
    BACKUPS: { list: async () => ({ objects: [], truncated: false }), put: async () => ({}) },
    SHARED_BRAIN: fetcher, SWARM_BRAIN: fetcher, WORKER_VERSION: 'test', ECHO_API_KEY: 'test',
  };
  let done;
  await worker.scheduled({ cron, scheduledTime: Date.parse(time) }, env, {
    waitUntil: (promise) => { done = promise; },
  });
  await done;
  return sql;
}

const scansFleet = (sql) => sql.some((text) => text.includes('INSERT INTO fleet_inventory'));

test('the weekly cron fires on a day on which the handler takes the fleet inventory', async () => {
  const weekly = CRONS.filter((cron) => cron.split(' ')[4] !== '*');
  assert.equal(weekly.length, 1);
  const [minute, hour, , , field] = weekly[0].split(' ');
  for (const day of cloudflareDays(field)) {
    // 2027-01-03 is a Sunday.
    const time = new Date(Date.UTC(2027, 0, 3 + day, Number(hour), Number(minute))).toISOString();
    assert.ok(scansFleet(await run(weekly[0], time)), `no inventory at ${time}`);
  }
});

test('no other day at the same hour takes the inventory', async () => {
  assert.equal(scansFleet(await run('0 3 * * SUN', '2027-01-09T03:00:00Z')), false);
});

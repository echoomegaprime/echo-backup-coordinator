// SDK gate, action-to-capability parity (SDK1 inventory, SDK6 enforcement, repository half).
// Every HTTP route in src/index.ts, every cron in wrangler.toml and every flag of the
// local operator tool must appear in sdk/actions.json, and nothing may appear there that the
// code does not have. Registration against the live gate (SDK2-SDK5) is not checked here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const CAP_ID = /^echo\.[a-z0-9_]+\.[a-z0-9_]+$/;
const STATUSES = new Set(['unregistered', 'registered', 'not_invocable']);

function codeRoutes() {
  const src = read('src/index.ts');
  const routes = new Set();
  for (const m of src.matchAll(/if \(path === '([^']+)' && method === '([A-Z]+)'\)/g)) routes.add(`${m[2]} ${m[1]}`);
  for (const m of src.matchAll(/const (\w+) = path\.match\(\/\^(.+?)\$\/\);/g)) {
    const path = m[2].replace(/\\\//g, '/').replace(/\([^)]*\)/g, '{}');
    for (const g of src.matchAll(new RegExp(`if \\(${m[1]} && method === '([A-Z]+)'\\)`, 'g'))) routes.add(`${g[1]} ${path}`);
  }
  return routes;
}

function codeCrons() {
  const block = read('wrangler.toml').match(/crons\s*=\s*\[([\s\S]*?)\]/);
  return new Set(block ? [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : []);
}

function codeCliFlags() {
  return new Set([...read('scripts/local_backup_check.py').matchAll(/add_argument\("(--[a-z-]+)"/g)].map((m) => m[1]));
}

const manifest = () => JSON.parse(read('sdk/actions.json'));
const sorted = (s) => [...s].sort();

test('the code surface is what this test thinks it is', () => {
  assert.ok(codeRoutes().size >= 10, 'route extraction found too few routes; update the extractor');
  assert.ok(codeCrons().size >= 1, 'cron extraction found nothing');
  assert.ok(codeCliFlags().has('--source'), 'CLI flag extraction found nothing');
});

test('every HTTP route has exactly one manifest action and nothing extra', () => {
  const listed = manifest().actions.filter((a) => a.kind === 'http').map((a) => `${a.method} ${a.path}`);
  assert.equal(new Set(listed).size, listed.length, 'duplicate route in sdk/actions.json');
  assert.deepEqual(sorted(listed), sorted(codeRoutes()));
});

test('every cron trigger has a manifest action and nothing extra', () => {
  const listed = manifest().actions.filter((a) => a.kind === 'cron').map((a) => a.schedule);
  assert.deepEqual(sorted(listed), sorted(codeCrons()));
});

test('the local operator tool flags are exactly covered by its manifest actions', () => {
  const listed = new Set(manifest().actions.filter((a) => a.kind === 'cli').flatMap((a) => a.flags));
  assert.deepEqual(sorted(listed), sorted(codeCliFlags()));
});

test('capability ids are well formed, unique, and every action has an honest status', () => {
  const m = manifest();
  assert.equal(m.schema_version, 1);
  const ids = m.actions.map((a) => a.cap_id).filter((id) => id !== null);
  assert.equal(new Set(ids).size, ids.length, 'duplicate cap_id');
  for (const a of m.actions) {
    assert.ok(STATUSES.has(a.status), `bad status ${a.status} for ${a.cap_id}`);
    assert.ok(typeof a.description === 'string' && a.description.length > 0, `no description for ${a.cap_id}`);
    assert.ok(Number.isInteger(a.danger_tier) && a.danger_tier >= 0 && a.danger_tier <= 3, `bad tier for ${a.cap_id}`);
    if (a.status === 'not_invocable') {
      assert.equal(a.cap_id, null);
      assert.ok(a.gap, 'a not_invocable action must say why');
    } else {
      assert.match(a.cap_id, CAP_ID);
      assert.ok(!a.cap_id.startsWith('echo.backup.'), 'echo.backup.* belongs to the FORGE backup surface, not this Worker');
    }
    if (a.status === 'registered') assert.ok(a.evidence, `${a.cap_id} is marked registered without evidence`);
  }
});

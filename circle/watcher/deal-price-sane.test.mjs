// The plausible-price rule exists twice: in judge.mjs (watcher) and in the deals_price_sane trigger
// (supabase/migrations/20261118_deal_price_sane.sql). Change both or neither — this fails when they drift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { implausiblyCheap, implausiblyDear } from './judge.mjs';

const sql = readFileSync(new URL('../supabase/migrations/20261118_deal_price_sane.sql', import.meta.url), 'utf8');
const constant = (name) => {
  const m = sql.match(new RegExp(`${name}\\s+constant numeric\\s*:=\\s*([\\d.]+)`));
  assert.ok(m, `the migration must declare ${name}`);
  return Number(m[1]);
};

test('the SQL floor is the JS floor: the cheapest night judge.mjs accepts, and one cent under it', () => {
  const lo = constant('lo');
  assert.equal(implausiblyCheap({ usdNightly: lo, nights: 7 }), false, `$${lo} is the first believable night`);
  assert.equal(implausiblyCheap({ usdNightly: lo - 0.01, nights: 7 }), true, 'one cent under the SQL floor must be refused by JS too');
});

test('the SQL ceiling is the JS ceiling', () => {
  const hi = constant('hi');
  assert.equal(implausiblyDear({ usdNightly: hi, nights: 7 }), false);
  assert.equal(implausiblyDear({ usdNightly: hi + 0.01, nights: 7 }), true);
});

test('the 17 Oct $71 week would be refused by the rule the SQL states', () => {
  // $71 for 7 nights = $10.14 a night, under the floor.
  assert.ok(71 / 7 < constant('lo'));
});

test('the trigger never blocks a retire or a seen_at refresh, and covers insert and update', () => {
  assert.match(sql, /before insert or update on deals/);
  assert.match(sql, /new\.status is distinct from 'live'[\s\S]*return new/, 'a row that is not live passes');
  assert.match(sql, /new\.points_per_night is not distinct from old\.points_per_night/, 'an unchanged price passes');
});

test('the migration does not change or delete existing rows', () => {
  // Strip comments, then no statement may be a DML write against deals.
  const code = sql.replace(/--.*$/gm, '');
  assert.doesNotMatch(code, /\b(delete\s+from|update\s+deals|truncate|insert\s+into\s+deals)\b/i);
});

// The plausible-price rule exists twice: in judge.mjs (watcher) and in the deals_price_sane trigger
// (supabase/migrations/20261118_deal_price_sane.sql). Change both or neither — this fails when they drift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { implausiblyCheap, implausiblyDear } from './judge.mjs';
import { rowUsdNightly } from './verify.mjs';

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

test('the 17 Oct $71 week is refused by both: the floor the SQL states and judge.mjs', () => {
  // $71 for 7 nights = $10.14 a night, under the floor.
  const nightly = 71 / 7;
  assert.ok(nightly < constant('lo'), 'the SQL floor sits above it');
  assert.equal(implausiblyCheap({ usdNightly: nightly, nights: 7 }), true, 'and judge.mjs refuses it');
});

test('points become dollars the same way on both sides: points_per_night / (points per dollar x (1 + share))', () => {
  // The limits mean nothing if the two sides convert differently: dropping the share would move both limits
  // by 15 per cent and every other test here would still pass. verify.mjs rowUsdNightly is the JS sum.
  // At the live numbers (100 points a dollar, a 15 per cent share) a $280 week is $40 a night: the floor.
  const nightly = rowUsdNightly({ points_total: 32200, nights: 7 }, { pointsPerDollar: 100, serviceRate: 0.15 });
  assert.ok(Math.abs(nightly - constant('lo')) < 1e-6, `JS reads 32,200 points over 7 nights as $${nightly} a night`);
  assert.match(sql, /usd\s*:=\s*new\.points_per_night\s*\/\s*\(\s*ppd\s*\*\s*\(\s*1\s*\+\s*svc\s*\)\s*\)/, 'the trigger divides by points per dollar and the share');
  assert.match(sql, /coalesce\(nullif\(points_per_dollar,\s*0\),\s*100\)/, 'same default as rowUsdNightly: 100 points a dollar');
  assert.match(sql, /coalesce\(service_rate,\s*0\)/, 'same default as rowUsdNightly: no share');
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

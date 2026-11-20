import { test } from 'node:test';
import assert from 'node:assert/strict';
import { worthPosting, implausiblyCheap, implausiblyDear, asDeal, resolveStay, capPerResortMonth, dedupeKey, ourPrice, retailPrice } from './judge.mjs';

const SURF = 'a1b2c3d4-0000-4000-8000-000000000001';
const catalog = new Map([[SURF, { id: SURF, name: 'Marriott’s Aruba Surf Club', rate_low_usd: 135, rate_high_usd: 310, rate_peak_usd: 580, retail_usd: 850 }]]);
const noRetail = new Map([[SURF, { id: SURF, name: 'Marriott’s Aruba Surf Club', rate_low_usd: 135, rate_high_usd: 310, rate_peak_usd: 580, retail_usd: null }]]);
const cfg = { minNights: 0, maxNightly: 0, mustBeatOurs: true, beatBy: 0.15, pointsPerUsd: 100 };
// A September week: low band all seven nights, so ours = 7 × 135 = 945 and retail = 7 × 850 = 5,950.
const week = { from: '2026-09-26', to: '2026-10-03', nights: 7 };
const find = (o) => ({ ...week, stayId: SURF, externalId: `x-${Math.random()}`, ...o });

test('pricing helpers', () => {
  assert.equal(ourPrice(catalog.get(SURF), week.from, 7), 945);
  assert.equal(retailPrice(catalog.get(SURF), 7), 5950);
  assert.equal(retailPrice(noRetail.get(SURF), 7), null);
});

test('an Interval week at a catalog stay posts whatever it costs — even above the public rate', () => {
  assert.equal(worthPosting(find({ source: 'interval', usdTotal: 7000, usdNightly: 1000 }), catalog, cfg), true);
});

test('an unpriced Interval week still posts, at our own rate, and the note says so', () => {
  const f = find({ source: 'interval', usdTotal: 0, usdNightly: 0, unitCode: 'MSU' });
  assert.equal(worthPosting(f, catalog, cfg), true);
  const d = asDeal(f, cfg, { pointsPerDollar: 100, serviceRate: 0.15 });
  assert.equal(d.usdTotal, 945);
  assert.match(d.note, /Interval showed no price/);
  assert.equal(d.pointsTotal, Math.round(945 * 100 * 1.15));
});

test('an unpriced Interval week at a stay with no rates cannot post', () => {
  const bare = new Map([[SURF, { id: SURF, name: 'x', retail_usd: 850 }]]);
  assert.equal(worthPosting(find({ source: 'interval', usdTotal: 0 }), bare, cfg), false);
});

test('RedWeek posts only when well under the PUBLIC rate, not our Getaway-anchored one', () => {
  // 20% under retail (5,950 × 0.8 = 4,760) — posts, although it is far above ours (945).
  assert.equal(worthPosting(find({ source: 'redweek', usdTotal: 4760, usdNightly: 680 }), catalog, cfg), true);
  // 10% under — does not.
  assert.equal(worthPosting(find({ source: 'redweek', usdTotal: 5355, usdNightly: 765 }), catalog, cfg), false);
  // No public rate on file — nothing honest to compare with.
  assert.equal(worthPosting(find({ source: 'redweek', usdTotal: 1165, usdNightly: 166 }), noRetail, cfg), false);
  // Filter off — posts regardless.
  assert.equal(worthPosting(find({ source: 'redweek', usdTotal: 5355, usdNightly: 765 }), catalog, { ...cfg, mustBeatOurs: false }), true);
});

test('nothing posts without a catalog stay, whatever the source', () => {
  for (const source of ['interval', 'redweek', 'vakaymood']) {
    assert.equal(worthPosting(find({ source, stayId: null, usdTotal: 100, usdNightly: 15 }), catalog, cfg), false);
  }
  assert.equal(worthPosting(find({ source: 'redweek', taken: true, usdTotal: 100, usdNightly: 15 }), catalog, cfg), false);
});

test('points are all-in: the owner’s ask, times points to the dollar, plus the Circle’s share', () => {
  const d = asDeal(find({ source: 'redweek', usdTotal: 1165, usdNightly: 166.43, unit: 'Studio Queen, Oceanside' }), cfg, { pointsPerDollar: 100, serviceRate: 0.15 });
  assert.equal(d.pointsTotal, Math.round(1165 * 100 * 1.15));
  // A week stays on the board until the end of its check-in DAY in Aruba, not noon UTC: someone
  // can still take a room that checks in this afternoon. Aruba is UTC-4 with no daylight saving,
  // so the last second of the 26th on the island is 03:59:59 on the 27th in UTC.
  assert.equal(d.expiresAt, '2026-09-27T03:59:59.000Z');
  assert.match(d.title, /owner asking \$166 a night on RedWeek/);
  assert.doesNotMatch(d.title, /sav/i);
});

test('retail_usd on the posted deal is the public rate for those nights, so "under the public rate" is true', () => {
  const f = find({ source: 'redweek', usdTotal: 1165, usdNightly: 166.43 });
  worthPosting(f, catalog, cfg);
  assert.equal(asDeal(f, cfg, {}).retailUsd, 5950);
});

test('the cap keeps the cheapest three owner weeks per resort per month and never caps Interval', () => {
  const rw = [1, 2, 3, 4, 5].map(n => find({ source: 'redweek', usdNightly: 100 * n, usdTotal: 700 * n }));
  const iv = [1, 2, 3, 4].map(n => find({ source: 'interval', usdNightly: 50 * n, usdTotal: 350 * n }));
  const other = find({ source: 'redweek', from: '2026-11-07', to: '2026-11-14', usdNightly: 900, usdTotal: 6300 });
  const kept = capPerResortMonth([...rw, ...iv, other], 3);
  assert.equal(kept.filter(f => f.source === 'interval').length, 4);
  const sept = kept.filter(f => f.source === 'redweek' && f.from.startsWith('2026-09'));
  assert.deepEqual(sept.map(f => f.usdNightly), [100, 200, 300]);
  assert.equal(kept.includes(other), true);
});

test('a find is placed in the catalog by name however the site spells it', () => {
  assert.equal(resolveStay({ ourName: "Marriott's Aruba Surf Club" }, catalog), SURF);
  assert.equal(resolveStay({ resortName: 'Aruba Surf Club' }, catalog), SURF);
  assert.equal(resolveStay({ resortName: 'Aruba' }, catalog), null);
  assert.equal(resolveStay({ resortName: 'Surf' }, catalog), null);
  assert.equal(resolveStay({ resortName: 'Surf Club', text: 'Marriott\'s Aruba Surf Club Palm Beach · ARUBA · DCB MSU' }, catalog), SURF);
  assert.equal(resolveStay({ ourName: 'Eagle Aruba Resort & Casino' }, new Map([['e', { id: 'e', name: 'Eagle Aruba Resort' }]])), 'e');
  assert.equal(resolveStay({ stayId: 'kept' }, catalog), 'kept');
});

test('the same week from two sources is one week', () => {
  const a = { stayId: SURF, from: week.from, to: week.to, unit: 'Studio Queen, Oceanside' };
  const b = { stayId: SURF, from: week.from, to: week.to, unit: 'studio queen oceanside' };
  assert.equal(dedupeKey(a), dedupeKey(b));
});

// A price can be parsed perfectly and still be impossible. On 17 October 2026 the board
// offered a week at Barceló Aruba for $71 — roughly $10 a night, at a resort that runs nearer
// $500 — and RedWeek had already pulled the listing. Every test passed, because they tested
// the parser, which was right. Nothing asked whether the number could be true.
test('an impossibly cheap week is a data error, not a find', () => {
  const cfg = { minNights: 1, mustBeatOurs: false };
  const barcelo = { taken: false, stayId: 's1', from: '2026-12-19', to: '2026-12-26',
    nights: 7, usdNightly: 10, usdTotal: 71, source: 'redweek' };
  assert.equal(worthPosting(barcelo, new Map(), cfg), false, 'the $71 week got through again');

  // And the same figure from Interval, which takes a different path through worthPosting.
  assert.equal(worthPosting({ ...barcelo, source: 'interval' }, new Map(), cfg), false);
});

test('a genuinely cheap week still gets through', () => {
  const cfg = { minNights: 1, mustBeatOurs: false };
  const real = { taken: false, stayId: 's1', from: '2026-12-19', to: '2026-12-26',
    nights: 7, usdNightly: 220, usdTotal: 1540, source: 'redweek' };
  assert.equal(worthPosting(real, new Map(), cfg), true, 'the floor is swallowing real finds');
});

test('the floor is judged per night, not per stay', () => {
  // $300 total sounds like plenty until you notice it is a single night.
  assert.equal(implausiblyCheap({ usdTotal: 300, nights: 1 }, {}), false);
  assert.equal(implausiblyCheap({ usdTotal: 200, nights: 7 }, {}), true);
});

// A find that arrived without `nights` used to be divided by ONE: $71 for seven nights read as "$71 a night"
// and went through the $40 floor, the 17 October week by another door. Its dates say how long the stay is,
// and when nothing can say, the guard refuses. It never guesses one night.
test('nights missing: the floor takes the stay length from the dates, not from 1', () => {
  const c = { minNights: 1, mustBeatOurs: false };
  const noNights = { taken: false, stayId: 's1', from: '2026-12-19', to: '2026-12-26', usdTotal: 71, source: 'interval' };
  assert.equal(implausiblyCheap(noNights, c), true, '$71 for seven nights got through the floor');
  assert.equal(worthPosting(noNights, new Map(), c), false);
  assert.equal(worthPosting({ ...noNights, source: 'redweek' }, new Map(), c), false);
  // Tighter, not shut: a believable week with no nights field still gets through.
  assert.equal(worthPosting({ ...noNights, usdTotal: 1200 }, new Map(), c), true, 'every nights-less week is being refused');
});

test('a stay length that cannot be told is refused, never read as one night', () => {
  const c = { minNights: 1, mustBeatOurs: false };
  const base = { taken: false, stayId: 's1', usdTotal: 300, source: 'interval' };   // $300 is a believable night and a believable week
  const refused = (f) => implausiblyCheap(f, c) || implausiblyDear(f, c);
  assert.equal(refused({ ...base, nights: 7, from: '2026-12-19', to: '2026-12-26' }), false, 'control: a known week at $300 is fine');
  for (const [why, f] of Object.entries({
    'half a night': { nights: 0.5 }, 'zero nights': { nights: 0 }, 'negative nights': { nights: -3 },
    'part of a week': { nights: 6.5 }, 'nights not a number': { nights: NaN },
    'inverted dates': { from: '2026-12-26', to: '2026-12-19' }, 'same-day dates': { from: '2026-12-19', to: '2026-12-19' },
    'one date': { from: '2026-12-19' }, 'no dates': {}, 'words for dates': { from: 'soon', to: 'later' },
    'a year apart': { from: '2026-12-19', to: '2027-12-26' },
  })) assert.equal(refused({ ...base, ...f }), true, `${why}: a price it could not divide got through`);
  // A find that carries a nightly figure is judged on that figure, whatever its other fields say.
  assert.equal(refused({ ...base, usdNightly: 300, nights: 0 }), false, 'a priced night is refused for a missing count');
  // Dates and a total reach the guard through worthPosting too.
  for (const dates of [{ from: '2026-12-26', to: '2026-12-19' }, { from: '2026-12-19', to: '2026-12-19' }])
    assert.equal(worthPosting({ ...base, usdTotal: 71, ...dates }, new Map(), c), false, 'a $71 stay with impossible dates was posted');
});

test('a stay length worked out from dates is capped at 30 nights', () => {
  // $1,300 over 30 nights is $43 a night: believable. Over 31 nights it is a span nobody lists, so it is refused.
  assert.equal(implausiblyCheap({ from: '2026-12-01', to: '2026-12-31', usdTotal: 1300 }, {}), false, '30 nights');
  assert.equal(implausiblyCheap({ from: '2026-12-01', to: '2027-01-01', usdTotal: 1300 }, {}), true, '31 nights');
  // Given enough nights, a span hides a lost decimal point: $63,346 over 43 nights is $1,473 a night.
  assert.equal(implausiblyDear({ from: '2026-12-19', to: '2027-01-31', usdTotal: 63346 }, {}), true, '43 nights');
  assert.equal(implausiblyDear({ from: '2026-12-19', to: '2027-12-26', usdTotal: 63346 }, {}), true, 'a year span');
});

test('the ceiling is never loosened: a week with no nights is still divided by one there', () => {
  // Deliberate (R-131). A real $2,100 week that lost its nights field is refused rather than waved through. A
  // nights-less find is rare, and refusing it costs one missed post.
  assert.equal(implausiblyDear({ from: '2026-12-19', to: '2026-12-26', usdTotal: 2100 }, {}), true);
  assert.equal(implausiblyDear({ from: '2026-12-19', to: '2026-12-26', usdTotal: 1500 }, {}), false, 'at the line, as before');
});

// What the guard refused up to 20 Nov 2026, written out as the oracle (the nights default was ONE, so every
// total was read as one night). Everything it refused is refused now; it may refuse more, never less. A change
// that fails this test is a loosening, and that is Victor's call (R-131), not a fix.
test('the guard refuses everything the guard of 20 Nov refused', () => {
  const was = (f) => {
    const nightly = f.usdNightly > 0 ? f.usdNightly : (f.usdTotal > 0 ? f.usdTotal / Math.max(1, f.nights || 1) : 0);
    return (nightly > 0 && nightly < 40) || nightly > 1500;
  };
  const dates = [{}, { from: '2026-12-19', to: '2026-12-26' }, { from: '2026-12-19', to: '2026-12-19' },
    { from: '2026-12-26', to: '2026-12-19' }, { from: '2026-12-19', to: '2027-12-26' }, { from: 'soon', to: 'later' }];
  let n = 0;
  for (const nights of [undefined, null, 0, -3, 0.5, 1, 6, 7, 14, NaN]) for (const d of dates)
    for (const usdNightly of [undefined, 0, 39, 40, 1500, 1501]) for (const usdTotal of [undefined, 0, 10, 71, 280, 300, 1500, 1501, 2100, 63346]) {
      const f = { nights, ...d, usdNightly, usdTotal }; n++;
      if (was(f)) assert.ok(implausiblyCheap(f) || implausiblyDear(f), `now passes what it refused: ${JSON.stringify(f)}`);
    }
  assert.equal(n, 3600, 'the sweep ran every input');
});

// The other half of the same rule. A decimal point lost on a Getaway turns $633 into $63,346; the
// floor never sees that, and a member quoted $9,000 a night is as wrong as one quoted $10.
test('an impossibly dear week is a data error too, from either source', () => {
  const cfg = { minNights: 1, mustBeatOurs: false };
  const typo = { taken: false, stayId: 's1', from: '2026-12-19', to: '2026-12-26',
    nights: 7, usdNightly: 9049.43, usdTotal: 63346, source: 'interval' };
  assert.equal(implausiblyDear(typo, cfg), true);
  assert.equal(worthPosting(typo, new Map(), cfg), false, 'a $63,346 week got through');
  assert.equal(worthPosting({ ...typo, source: 'redweek' }, new Map(), cfg), false);
});

test('the ceiling is generous: a dear real week, and an unpriced one, are not caught by it', () => {
  const cfg = { minNights: 1, mustBeatOurs: false };
  const dear = { taken: false, stayId: 's1', from: '2026-12-26', to: '2027-01-02', nights: 7, usdNightly: 1100, usdTotal: 7700, source: 'interval' };
  assert.equal(implausiblyDear(dear, cfg), false);
  assert.equal(worthPosting(dear, new Map(), cfg), true);
  assert.equal(implausiblyDear({ nights: 7 }, cfg), false, 'no price is a different question');
  assert.equal(implausiblyDear({ usdNightly: 2000, nights: 7 }, { maxPlausibleNightly: 0 }), false, '0 turns it off');
  assert.equal(implausiblyDear({ usdTotal: 7 * 1501, nights: 7 }, {}), true, 'judged per night from the total when no nightly is given');
});

test('a find may carry a note about where it was read, and it reaches the board', () => {
  const f = { source: 'interval', stayId: 's1', from: '2026-12-19', to: '2026-12-26', nights: 7, usdTotal: 633.46, externalId: 'interval:s1:2026-12-19:2026-12-26', seenNote: 'Read off Interval at 14:03' };
  assert.match(asDeal(f, { pointsPerUsd: 100 }, {}).note, /Read off Interval at 14:03/);
});

test('the horizon: a week checking in between today (Aruba) and 90 days on', async () => {
  const { inHorizon } = await import('./judge.mjs');
  const now = Date.parse('2026-10-22T16:00:00Z');
  assert.equal(inHorizon({ from: '2026-10-22' }, 90, now), true, 'today');
  assert.equal(inHorizon({ from: '2027-01-20' }, 90, now), true, 'the 90th day');
  assert.equal(inHorizon({ from: '2027-01-21' }, 90, now), false, 'the 91st');
  assert.equal(inHorizon({ from: '2026-10-21' }, 90, now), false, 'yesterday');
  assert.equal(inHorizon({ from: '2026-10-22' }, 90, Date.parse('2026-10-23T02:00:00Z')), true, '22:00 on the 22nd in Aruba is still the 22nd');
  assert.equal(inHorizon({}, 90, now), false);
});

// No network: every fetch, VakayMood call and SMTP connection here is a stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed } from './scout-feeds.mjs';
import { statedDates, statedPrice, judgeItem, judgeListing } from './scout-judge.mjs';
import { sendMail, assertRecipient, digestMail, instantMail, VICTOR, renderEmail, buildMessage, weekItem, weeksMail, asciiName } from './scout-mail.mjs';
import { EventEmitter } from 'node:events';
import { collect, readFeed, emptyState, stopSource, stopped, scores, isoWeek, forDigest, instants, tipText, sendTips, mail, bestWeeks, digest, weeksNow } from './scout.mjs';
import { asDeal, usdFromPoints } from './judge.mjs';
import { ATOM, RSS, REDDIT, CHALLENGE } from './fixtures-scout-feeds.mjs';

const SURF = 'a1b2c3d4-0000-4000-8000-000000000001';
const catalog = new Map([[SURF, { id: SURF, name: 'Marriott’s Aruba Surf Club', rate_low_usd: 135, rate_high_usd: 310, rate_peak_usd: 580, retail_usd: 850 }]]);
const BEACH = 'a1b2c3d4-0000-4000-8000-000000000002';
catalog.set(BEACH, { id: BEACH, name: 'Test Beach Resort', rate_low_usd: 300, rate_high_usd: 310, rate_peak_usd: 400, retail_usd: 400 });
// Like for like: low-season studio at the Surf Club, 7 nights = public 850 x 135/310 x 7 = 2,591, the Circle's own 945. Beach 1BR: public 2,710, ours 2,100.
const rooms = new Map([[SURF, [{ bedrooms: 0, rate_factor: 1 }, { bedrooms: 0, rate_factor: 1.5 }]], [BEACH, [{ bedrooms: 1, rate_factor: 1 }]]]);
const cfg = { rooms };
const NOW = Date.parse('2026-10-23T14:00:00Z');
const item = (title, summary = '') => ({ id: title, title, summary, link: 'https://x.test/1' });
const judge = (t, s) => judgeItem(item(t, s), { catalog, cfg, now: NOW, source: 'travelzoo' });

test('feeds parse: Atom, RSS and Reddit, entities and emoji intact', () => {
  const a = parseFeed(ATOM); assert.equal(a.length, 2);
  assert.equal(a[0].title, '$719 & up -- Punta Cana: 4-night all-inclusive stay w/air');
  assert.equal(a[0].link, 'https://www.travelzoo.com/direct/vacations/caribbean/-719-up-Punta-Cana-3292335/');
  assert.equal(a[0].published, '2026-10-23T14:01:00.000Z');
  const r = parseFeed(RSS); assert.equal(r[0].id, 'https://www.holidaypirates.com/hotels/nantwich'); assert.match(r[0].summary, /£199/);
  const d = parseFeed(REDDIT); assert.equal(d[0].link, 'https://www.reddit.com/r/Aruba/comments/abc/cheap_week/'); assert.equal(d[0].summary, 'Anyone want a cheap week?');
  assert.deepEqual(parseFeed('<html>not a feed</html>'), []);
});

test('dates and prices are read only as the text states them', () => {
  assert.deepEqual(statedDates('Nov 14-21', NOW), { from: '2026-11-14', to: '2026-11-21', nights: 7 });
  assert.deepEqual(statedDates('Dec 28 - Jan 4', NOW), { from: '2026-12-28', to: '2027-01-04', nights: 7 });
  assert.equal(statedDates('Sept 1-8', NOW).from, '2027-09-01');       // already past this year: the next one
  assert.equal(statedDates('valid through March', NOW), null);
  assert.equal(statedDates('Nov 1-30', NOW), null);                    // 16 nights is not a stay we compare
  assert.equal(statedPrice('$1,299 per person').perPerson, true);
  assert.equal(statedPrice('only £199 a night').usd, false);
  assert.equal(statedPrice('from $129 a night').perNight, true);
  assert.equal(statedPrice('free upgrade'), null);
});

test('judge classes: great, good, tip, drop, reject', () => {
  const great = judge('Aruba: Marriott’s Aruba Surf Club studio, Nov 14-21, $800 total', 'Hotel only.');
  assert.equal(great.cls, 'great'); assert.equal(great.find.usdTotal, 800); assert.equal(great.find.retailPrice, 2591.13); assert.equal(great.find.ourPrice, 945); assert.equal(great.find.stayId, SURF);
  assert.equal(judge('Aruba: Test Beach Resort 1 bedroom, Nov 14-21, $2,065 total').cls, 'good');       // 24% under 2,710 and under the Circle's 2,100
  assert.equal(judge('Aruba: Test Beach Resort 1 bedroom, Nov 14-21, $2,300 total').cls, 'drop');       // 15% under public but dearer than the Circle's own
  assert.equal(judge("Marriott's Aruba Surf Club studio, Nov 14-21, $1,200 total").cls, 'drop');  // 54% under public, but the Circle's own is $945
  assert.equal(judge("Marriott's Aruba Surf Club studio, Nov 14-21, $6,500 total").cls, 'drop');
  assert.equal(judge("Marriott's Aruba Surf Club studio, Nov 14-21, $2,500 total").cls, 'drop');
  assert.equal(judge("Marriott's Aruba Surf Club 2 bedroom, Nov 14-21, $800 total").cls, 'tip');   // no 2-bedroom in the catalog: no baseline
  assert.equal(judge("Marriott's Aruba Surf Club, Nov 14-21, $800 total").cls, 'tip');             // room size not stated
  assert.equal(judge('Aruba: 7 nights at Marriott’s Aruba Surf Club studio, $71 total, Nov 14-21').cls, 'reject');   // the $71 Barceló week: $10 a night
  assert.equal(judge("Marriott's Aruba Surf Club studio, Nov 14-21, $1,900 a night").cls, 'reject');
  assert.equal(judge("Marriott's Aruba Surf Club studio, Nov 14-21, $1,400 per person total").cls, 'tip');
  assert.equal(judge("Marriott's Aruba Surf Club studio 7 nights w/air from $1,100").cls, 'tip');
  assert.equal(judge("Marriott's Aruba Surf Club studio, $800 total").cls, 'tip');                 // no dates stated: never guessed
  assert.equal(judge('Aruba resort week, Nov 14-21, $800 total').cls, 'tip');
  assert.equal(judge("Marriott's Aruba Surf Club studio, Nov 14-21, £800 total").cls, 'tip');
  assert.equal(judge('Paris hotel $99 a night').cls, 'drop');
  assert.equal(judge('Aruba all-inclusive, no price in sight').cls, 'drop');
  assert.equal(judge('Punta Cana all-inclusive from Miami, 4 nights $799').cls, 'tip');
  assert.equal(judge('Punta Cana all-inclusive from Chicago, 4 nights $499').cls, 'drop');
  assert.equal(judge("Marriott's Aruba Surf Club studio $110 a night, Nov 14-21").cls, 'great');   // 770 vs 2,591
});

test('forum posts are tips only, and only when the title smells like a deal', () => {
  const t = (title) => judgeItem(item(title, 'Aruba'), { catalog, cfg, now: NOW, source: 'reddit-aruba', tipOnly: true });
  assert.equal(t('Cheap timeshare week deal for Aruba').cls, 'tip');
  assert.equal(t('Best beach?').cls, 'drop');
  assert.equal(t('Cheap timeshare week deal for Aruba').find, undefined);              // never posted to the board
});

test('listings: like-for-like public rate AND no dearer than the Circle\'s own, with the same floor and ceiling', () => {
  const l = (o) => ({ externalId: 'VK1', resortName: 'Marriott’s Aruba Surf Club', unitType: 'Studio', from: '2026-11-14', to: '2026-11-21', nights: 7, usdTotal: 800, bookingUrl: 'https://v.test/1', ...o });
  const J = (o, now) => judgeListing(l(o), { catalog, cfg, now });
  assert.equal(J().cls, 'great');
  assert.equal(J({ usdTotal: 1500 }).cls, 'drop');            // 42% under public, but dearer than the Circle's $945
  assert.equal(J({ usdTotal: 2400 }).cls, 'drop');
  assert.equal(J({ unitType: '2 Bedroom' }).cls, 'tip');      // no comparable room
  assert.equal(J({ unitType: 'Studio', bedrooms: 1 }).cls, 'tip');
  assert.equal(J({ usdTotal: 71 }).cls, 'reject');
  assert.equal(J({ usdTotal: 63346 }).cls, 'reject');
  assert.equal(J({ from: '2026-10-16', to: '2026-10-23' }, NOW).cls, 'drop');          // check-in already past
  assert.equal(J({ nights: 5 }).cls, 'reject');
  assert.equal(judgeListing(l({ resortName: 'Divi Village' }), { catalog, cfg }).cls, 'drop');
  // The flat headline figure (850 x 7 = 5,950) would have called a $2,000 studio "66% under". It is dearer than the Circle's own $945.
  assert.equal(J({ usdTotal: 2000 }).cls, 'drop');
});

test('a wall is a full stop for that source: 403, challenge page, timeout; and it is not asked again for 24 h', async () => {
  const res = (status, body) => async () => ({ status, ok: status < 400, text: async () => body });
  assert.deepEqual(await readFeed({ url: 'x' }, res(403, '')), { ok: false, why: 'HTTP 403' });
  assert.equal((await readFeed({ url: 'x' }, res(200, CHALLENGE))).why, 'challenge page');
  assert.equal((await readFeed({ url: 'x' }, async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); })).why, 'timeout');
  assert.equal((await readFeed({ url: 'x' }, res(200, ATOM))).items.length, 2);
  let calls = 0; const state = emptyState(); const logs = [];
  const fetchFn = async () => { calls++; return { status: 403, ok: false, text: async () => '' }; };
  const run = (now) => collect({ state, catalog, cfg: {}, now, log: (l) => logs.push(l), only: 'secretflying', fetchFn });
  await run(NOW); assert.equal(calls, 1); assert.ok(stopped(state, 'secretflying', NOW + 3600e3));
  await run(NOW + 3600e3); assert.equal(calls, 1);                                      // still stopped
  await run(NOW + 25 * 3600e3); assert.equal(calls, 2);                                 // a day later: one more look
  assert.ok(logs.some((l) => /403 -> full stop/.test(l)));
});

test('a full pass over fixtures and a stub VakayMood: counts per class, tips, nothing posted by itself', async () => {
  const state = emptyState(); const logs = [];
  const fetchFn = async (url) => ({ status: 200, ok: true, text: async () => (/travelzoo/.test(url) ? ATOM : /holiday/.test(url) ? RSS : /reddit/.test(url) ? REDDIT : CHALLENGE) });
  const vakay = async ({ slug }) => ({ deals: /surf-club/.test(slug) ? [{ externalId: 'VK1', resortName: 'Marriott’s Aruba Surf Club', slug, unitType: 'Studio', from: '2026-11-14', to: '2026-11-21', nights: 7, usdTotal: 800, bookingUrl: 'https://v.test/1' }] : [] });
  const fresh = await collect({ state, catalog, cfg, now: NOW, log: (l) => logs.push(l), fetchFn, vakay });
  assert.deepEqual(fresh.map((i) => i.cls).sort(), ['great', 'great', 'tip', 'tip', 'tip']);
  assert.equal(Object.values(state.stats.travelzoo)[0].great, 1);
  assert.equal(Object.values(state.stats.vakaymood)[0].great, 1);
  const again = await collect({ state, catalog, cfg, now: NOW + 3600e3, log: () => {}, fetchFn, vakay });
  assert.equal(again.length, 0);                                                        // seen items are not new
  const sent = []; sendTips({ state, fresh, log: () => {}, dry: false, run: (a) => sent.push(a) });
  assert.equal(sent.length, 3); assert.deepEqual(sent[0].slice(0, 2), ['post', 'deals']); assert.equal(sent[0][3], '--as'); assert.equal(sent[0][4], 'Deal scout');
  assert.match(sent[0][2], /not checked/);
  assert.doesNotMatch(tipText(fresh.find((i) => i.cls === 'tip')), /available|confirmed|sold out|verified/i);
});

test('mail: shadow mode refuses any other recipient before it connects; a ghost of a connection is never opened', async () => {
  assert.throws(() => assertRecipient('someone@example.com'), /shadow mode/);
  assert.throws(() => assertRecipient([VICTOR, 'someone@example.com']), /shadow mode/);
  assert.doesNotThrow(() => assertRecipient('VictorFromAruba@gmail.com'));
  const connect = () => { throw new Error('connected'); };
  await assert.rejects(sendMail({ to: 'someone@example.com', subject: 's', text: 't', pass: 'x', connect }), /shadow mode/);
  await assert.rejects(sendMail({ to: VICTOR, subject: 'bad\nBcc: x@y.z', text: 't', pass: 'x', connect }), /plain ASCII/);
  await assert.rejects(sendMail({ to: VICTOR, subject: 's', text: 't', pass: 'x', connect }), /connected/);   // allowed past the guard
});

test('mail: an explicit allowlist lets exactly the approved addresses through; every other address is still refused, and never named', async () => {
  const friend = 'friend@example.com'; const other = 'other@example.com';   // the fare watch's approved copy (state/fare-watch-to.json) and someone it never approved
  assert.deepEqual(assertRecipient(friend, true, [friend]), [friend]);
  assert.doesNotThrow(() => assertRecipient([VICTOR, ' Friend@Example.com '], true, [friend]));
  assert.throws(() => assertRecipient(other, true, [friend]), /shadow mode/);
  assert.throws(() => assertRecipient([VICTOR, friend, other], true, [friend]), (e) => /refused 1 other address$/.test(e.message) && !e.message.includes(other) && !e.message.includes(friend));
  assert.throws(() => assertRecipient(friend), (e) => /shadow mode/.test(e.message) && !e.message.includes(friend), 'with no allowlist, the old rule: Victor only, and the refusal does not repeat the address');
  assert.throws(() => assertRecipient(friend, true, [undefined, null, 3]), /shadow mode/, 'junk in the allowlist allows nothing');
  const connect = () => { throw new Error('connected'); };
  await assert.rejects(sendMail({ to: friend, allow: [friend], subject: 's', text: 't', pass: 'x', connect }), /connected/);   // through the guard, into the SMTP step
  await assert.rejects(sendMail({ to: other, allow: [friend], subject: 's', text: 't', pass: 'x', connect }), /shadow mode/);   // refused before any connection
});

test('mail says when it was seen and never claims availability; carries the price, the public rate and the trap', () => {
  const state = emptyState();
  const j = judgeListing({ externalId: 'VK1', resortName: 'Marriott’s Aruba Surf Club', unitType: 'Studio', from: '2026-11-14', to: '2026-11-21', nights: 7, usdTotal: 800, bookingUrl: 'https://v.test/1', usdFees: 0 }, { catalog, cfg });
  state.items.a = { src: 'vakaymood', first: NOW, last: NOW, cls: j.cls, pct: j.pct, find: j.find, url: 'https://v.test/1', onBoard: true };
  const m = digestMail(forDigest(state, NOW), NOW);
  assert.match(m.subject, /^Circle deal scout: 1 worth a look/);
  for (const re of [/\$800/, /\$2,591/, /69% under/, /last seen/, /checked again/, /https:\/\/v\.test\/1/, /stop/]) assert.match(m.text, re);
  assert.doesNotMatch(m.text, /\bavailable\b|\bconfirmed\b|sold out|verified/i);
  assert.match(instantMail(state.items.a).subject, /69% under public/);
  assert.equal(instants([state.items.a]).length, 1);
  state.items.a.mailedInstant = 1; assert.equal(instants([state.items.a]).length, 0);
});

test('score file counts per source and the ISO week', () => {
  const state = emptyState(); state.stats.travelzoo = { [isoWeek(NOW)]: { runs: 2, seen: 10, great: 1, good: 1, tip: 2 } };
  state.items.a = { src: 'travelzoo', first: NOW, last: NOW, cls: 'great', find: { stayId: SURF }, onBoard: true, postedAt: NOW, ref: 'other:travelzoo:a', goneAt: NOW + 3600e3 };
  const s = scores(state, isoWeek(NOW), { taps: [{ stay: SURF, at: new Date(NOW + 60e3).toISOString() }, { stay: 'other', at: new Date(NOW + 60e3).toISOString() }] }).travelzoo;
  assert.equal(s.stay_taps_after_posting, 1); assert.equal(s.retired_within_48h, 1); assert.equal(s.hit_rate, 0.2);
  assert.equal(isoWeek(Date.parse('2026-10-23T14:00:00Z')), '2026-W43');
});

// 8 Nov 2026: a deal at "Barcelo" (o with an acute accent) made instantMail put a non-ASCII character in the subject, the guard in
// sendMail refused it, and the whole collect run died before it sent anything - twice a day from 27 Oct. The old test only matched
// a regex on the composed subject and never sent it through the guard, so it could not see this.
test('an accented resort name still gets its alert: the subject is plain ASCII at the source, the body keeps the real name, and the guard still refuses a bad subject', async () => {
  const d = { src: 'vakaymood', first: NOW, last: NOW, cls: 'great', pct: 0.466, onBoard: true, url: 'https://v.test/2',
    find: { source: 'vakaymood', resortName: 'Barcel\u00f3 Aruba', unit: '2 Bedroom', from: '2026-12-19', to: '2026-12-26', nights: 7, usdTotal: 3000, usdNightly: 429, retailPrice: 5600, fees: 0, url: 'https://v.test/2' } };
  const m = instantMail(d);
  assert.match(m.subject, /^Circle deal: Barcelo Aruba, Dec 19 to Dec 26, 47% under public$/);
  assert.doesNotMatch(m.subject, /[^\x20-\x7e]/, 'no character outside plain ASCII');
  assert.match(m.text, /Barcel\u00f3 Aruba/, 'the body keeps the real name');
  const connect = () => { throw new Error('connected'); };
  await assert.rejects(sendMail({ to: VICTOR, subject: m.subject, text: m.text, pass: 'x', connect }), /connected/, 'the composed subject gets past the real guard');
  await assert.rejects(sendMail({ to: VICTOR, subject: 'Circle deal: Barcel\u00f3', text: 't', pass: 'x', connect }), /plain ASCII/, 'the guard is still there');
  // every other subject the scout composes from data goes the same way
  assert.doesNotMatch(digestMail([{ ...d, cls: 'great' }], NOW).subject, /[^\x20-\x7e]/);
});

test('one mail that cannot be sent does not stop the ones behind it, and the failure is reported rather than swallowed', async () => {
  const a = { n: 1 }, b = { n: 2 };
  const compose = (l) => l.map((i) => ({ subject: `s${i.n}`, text: 't', items: [i] }));
  const sentSubjects = [], lines = [];
  const send = async ({ subject }) => { if (subject === 's1') throw new Error('subject must be plain ASCII on one line'); sentSubjects.push(subject); return { subject, log: [] }; };
  const r = await mail({ list: [a, b], compose, flag: 'mailedInstant', state: {}, cfg: { shadow: true }, log: (l) => lines.push(l), dry: false, send, pass: 'x' });
  assert.deepEqual(sentSubjects, ['s2'], 'the second mail still went');
  assert.equal(a.mailedInstant, undefined, 'the one that failed is not marked as sent');
  assert.ok(b.mailedInstant, 'the one that went is');
  assert.equal(r.failed.length, 1);
  assert.match(r.failed[0].error, /plain ASCII/);
  assert.ok(lines.some((l) => /NOT sent.*s1.*plain ASCII/.test(l)), 'and it is said in the log');
});

// ---------------------------------------------------------------- the look (9 Nov 2026: "I want clean e-mail, professional looking")
const ITEM = { heading: 'Barceló Aruba', lines: ['7 nights, Dec 19 to Dec 26', '$476 a night, against $6,247 at the public rate'], price: '$3,333', note: 'for the stay, 47% under the public rate', link: 'https://vakaymood.com/listings/x', linkLabel: 'Open on VakayMood' };

test('renderEmail: a light 600 px card layout in the system font, a big price and ONE button per item, and nothing that tracks or loads from elsewhere', () => {
  const { html, text } = renderEmail({ title: 'Circle weeks', intro: 'Two weeks.', items: [{ heading: 'RedWeek' }, ITEM, { ...ITEM, heading: 'Second', link: 'https://www.redweek.com/posting/R1' }], footer: 'Only to you.' });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /max-width:600px/);
  assert.match(html, /-apple-system/);
  assert.match(html, /name="viewport"/, 'readable on a phone');
  assert.equal((html.match(/<a href=/g) || []).length, 2, 'one button per item, none for the section label');
  assert.match(html, /font-size:34px[^>]*>\$3,333</, 'the price is the biggest thing in the card');
  assert.match(html, /Open on VakayMood/);
  assert.match(html, /Barceló Aruba/, 'the real name is kept');
  assert.doesNotMatch(html, /<img|<script|<link|@import|url\(|<iframe|<form/i, 'no tracking pixel, no remote font, no script');
  assert.doesNotMatch(html.replace(/https:\/\/(vakaymood\.com|www\.redweek\.com)[^"]*/g, ''), /https?:\/\//, 'the only addresses in it are the ones passed in');
  assert.deepEqual([...new Set(html.match(/#[0-9a-f]{6}\b/gi).map((c) => c.toLowerCase()))].filter((c) => !['#1d1d1f', '#424245', '#6e6e73', '#86868b', '#f5f5f7', '#ffffff', '#e8e8ed'].includes(c)), ['#0071e3'], 'greys and ONE accent');
  for (const w of ['Circle weeks', 'Two weeks.', 'RedWeek', 'Barceló Aruba', '$3,333', 'https://vakaymood.com/listings/x', 'Only to you.']) assert.ok(text.includes(w), `the plain text carries ${w}`);
});

test('renderEmail: everything passed in is escaped, and only web addresses become links or pictures', () => {
  const { html } = renderEmail({ title: '<b>T</b>', intro: 'a & b', items: [{ heading: '<script>alert(1)</script>', lines: ['"quoted" <i>x</i>'], price: '$1', link: 'javascript:alert(1)' }, { heading: 'ok', link: 'https://x.test/a"onmouseover="y', image: 'data:image/png;base64,AAA' }], footer: '' });
  assert.doesNotMatch(html, /<script|<b>|<i>|javascript:|onmouseover=|data:image/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /a &amp; b/);
  assert.equal((html.match(/<a href=/g) || []).length, 0, 'an address that is not plain http(s) is not a link');
  const withImage = renderEmail({ title: 't', items: [{ heading: 'p', image: 'https://img.test/p.jpg' }] }).html;
  assert.match(withImage, /<img src="https:\/\/img\.test\/p\.jpg"/);
});

const unwrap = (b64) => Buffer.from(b64.replace(/\s+/g, ''), 'base64').toString('utf8').replace(/\r\n/g, '\n');
test('buildMessage: with html it is multipart/alternative, plain text first and HTML last, both intact; without html it is the single plain part it always was', () => {
  const base = { from: VICTOR, to: VICTOR, subject: 'Circle test', text: 'plain words\nsecond line ó', date: new Date('2026-11-09T12:00:00Z'), id: 'abc123' };
  const single = buildMessage(base);
  assert.match(single, /Content-Type: text\/plain; charset=utf-8/);
  assert.doesNotMatch(single, /multipart/);
  assert.equal(unwrap(single.split('\r\n\r\n')[1]), base.text);
  const html = '<p>café — $3,333</p>';
  const multi = buildMessage({ ...base, html });
  assert.match(multi, /Content-Type: multipart\/alternative; boundary="circle-abc123"/);
  const parts = multi.split('--circle-abc123').slice(1);
  assert.equal(parts.at(-1).trim(), '--', 'the boundary is closed');
  const [plain, rich] = parts.slice(0, 2);
  assert.match(plain, /Content-Type: text\/plain; charset=utf-8/);
  assert.match(rich, /Content-Type: text\/html; charset=utf-8/);
  assert.equal(unwrap(plain.split('\r\n\r\n')[1]), base.text, 'the plain text is kept whole');
  assert.equal(unwrap(rich.split('\r\n\r\n')[1]), html);
  assert.ok(multi.indexOf('text/plain') < multi.indexOf('text/html'), 'HTML last: that is the one a mail app shows');
});

/** A scripted SMTP server on a fake socket: enough of the conversation for sendMail to run end to end. */
function fakeSmtp() {
  const sock = new EventEmitter(), written = [];
  let data = false;
  const say = (r) => setImmediate(() => sock.emit('data', r));
  sock.setTimeout = () => {}; sock.destroy = () => {};
  sock.write = (chunk) => {
    const s = String(chunk); written.push(s);
    if (data) { if (s.endsWith('\r\n.\r\n')) { data = false; say('250 2.0.0 OK fake-queued\r\n'); } return; }
    const cmd = s.trim().split(' ')[0].toUpperCase();
    if (cmd === 'EHLO') say('250-fake\r\n250 AUTH PLAIN\r\n'); else if (cmd === 'STARTTLS') say('220 ready\r\n'); else if (cmd === 'AUTH') say('235 ok\r\n');
    else if (cmd === 'MAIL' || cmd === 'RCPT') say('250 ok\r\n'); else if (cmd === 'DATA') { data = true; say('354 go\r\n'); } else if (cmd === 'QUIT') say('221 bye\r\n');
  };
  setImmediate(() => sock.emit('data', '220 hello\r\n'));
  return { sock, written };
}
test('sendMail carries the HTML: one message, both parts, the server\'s 250 in the log; without html nothing changes', async () => {
  for (const html of [null, '<p>hello</p>']) {
    const { sock, written } = fakeSmtp();
    const r = await sendMail({ to: VICTOR, subject: 'Circle test', text: 'plain words', html, pass: 'x', connect: () => sock, upgrade: () => sock });
    const wire = written.join('');
    assert.equal(/multipart\/alternative/.test(wire), !!html);
    assert.match(wire, /Content-Type: text\/plain; charset=utf-8/, 'the plain text is always there');
    assert.equal(/text\/html/.test(wire), !!html);
    assert.ok(r.log.some((l) => /S: 250 2\.0\.0 OK fake-queued/.test(l)));
    assert.ok(!wire.includes('x\r\n') || !/AUTH PLAIN x/.test(wire), 'the password never travels in the clear');
  }
});

test('the instant mail and the digest carry an HTML version of the same facts, and a hostile name in a listing cannot break it', () => {
  const d = { src: 'vakaymood', first: NOW, last: NOW, cls: 'great', pct: 0.466, onBoard: true, url: 'https://v.test/2',
    find: { source: 'vakaymood', resortName: 'Barceló <b>Aruba</b>', unit: '2 Bedroom', from: '2026-12-19', to: '2026-12-26', nights: 7, usdTotal: 3000, usdNightly: 429, retailPrice: 5600, fees: 0, url: 'https://v.test/2' } };
  for (const m of [instantMail(d), digestMail([d], NOW)]) {
    assert.ok(m.html && m.text, 'both versions');
    assert.match(m.html, /\$3,000/);
    assert.match(m.html, /href="https:\/\/v\.test\/2"/);
    assert.match(m.html, /Barceló &lt;b&gt;Aruba&lt;\/b&gt;/);
    assert.match(m.html, /That was then: it has to be checked again/);
    assert.doesNotMatch(m.html, /\bavailable\b|\bconfirmed\b|sold out|verified/i, 'the HTML never claims availability either');
    assert.doesNotMatch(m.subject, /[^\x20-\x7e]/);
  }
  assert.match(instantMail(d).text, /A big one\./, 'and the plain text is the one it was');
});

test('a board week is shown with its source named properly, whole-week prices for Interval, and an old sighting in words', () => {
  const NOW2 = Date.parse('2026-11-09T14:00:00Z');
  const w = { resort: 'Barceló Aruba', unit: '1 Bedroom Unit', sleeps: 4, from: '2026-12-19', to: '2026-12-26', nights: 7, usdTotal: 3077, usdNightly: 440, retail: 4900, source: 'redweek', seenMs: NOW2 - 3 * 3600e3, url: 'https://www.redweek.com/posting/R1' };
  const it = weekItem(w, NOW2);
  assert.equal(it.linkLabel, 'Open on RedWeek');
  assert.match(it.lines.join(' '), /From RedWeek, last seen Nov 9, 07:00 Aruba time/);
  assert.equal(it.price, '$3,077');
  assert.equal(it.note, 'for the week, 37% under the public rate');
  assert.match(it.lines[1], /\$440 a night, against \$4,900 at the public rate/);
  const iv = weekItem({ ...w, source: 'interval', usdNightly: 440 }, NOW2);
  assert.doesNotMatch(iv.lines.join(' '), /a night/, 'Interval sells whole weeks: no nightly rate is shown for something that cannot be booked nightly');
  assert.match(iv.lines.join(' '), /whole weeks/);
  assert.match(iv.lines.join(' '), /From Interval/);
  const old = weekItem({ ...w, seenMs: NOW2 - 5 * 864e5 }, NOW2);
  assert.match(old.lines.join(' '), /last seen 5 days ago/);
});

test('mail() hands the HTML to the sender along with the plain text, and a message without HTML still goes as plain text', async () => {
  const seen = [];
  const send = async (m) => { seen.push(m); return { subject: m.subject, log: [] }; };
  const items = [{ n: 1 }, { n: 2 }];
  const compose = (l) => l.map((i) => (i.n === 1 ? { subject: 's1', text: 't1', html: '<p>h1</p>', items: [i] } : { subject: 's2', text: 't2', items: [i] }));
  await mail({ list: items, compose, flag: 'mailedInstant', state: {}, cfg: { shadow: true }, log: () => {}, dry: false, send, pass: 'x' });
  assert.deepEqual(seen.map((m) => [m.subject, m.text, m.html ?? null]), [['s1', 't1', '<p>h1</p>'], ['s2', 't2', null]]);
});

// ---------------------------------------------------------------- RedWeek in the 08:00 digest (9 Nov 2026: Victor, "Yes")
test('usdFromPoints is the exact inverse of how asDeal prices a week in points', () => {
  const settings = { pointsPerDollar: 100, serviceRate: 0.15 };
  for (const usd of [1550, 1704, 3077, 3333.33, 195.5]) {
    const deal = asDeal({ source: 'redweek', externalId: 'R1', stayId: 's', from: '2026-12-01', to: '2026-12-08', nights: 7, usdTotal: usd, usdNightly: usd / 7 }, { pointsPerUsd: 100 }, settings);
    assert.ok(Math.abs(usdFromPoints(deal.pointsTotal, settings) - usd) < 0.01, `${usd} -> ${deal.pointsTotal} points -> ${usdFromPoints(deal.pointsTotal, settings)}`);
  }
  assert.ok(Math.abs(usdFromPoints(115000, { pointsPerDollar: 100 }) - 1150) < 0.01, 'no service rate set: points are just dollars times 100');
});

const NOW2 = Date.parse('2026-11-09T12:00:00Z');                      // 08:00 Aruba, 9 Nov
const SETTINGS = { pointsPerDollar: 100, serviceRate: 0.15 };
// Surf Club studio, low season, 7 nights: the like-for-like public rate is $2,591 and the Circle's own price $945 (see the judge tests above).
// The stored retail_usd of a RedWeek row is the watcher's FLAT retail x nights ($5,950): the digest must not use it.
const rwRow = (id, usdTotal, over = {}) => ({ stay_id: SURF, title: `Marriott’s Aruba Surf Club · Studio Queen, Garden · owner asking $${Math.round(usdTotal / 7)} a night on RedWeek`,
  note: 'Studio Queen, Garden · sleeps 4 · Garden view · RedWeek protects the payment', from_date: '2026-11-14', to_date: '2026-11-21', nights: 7,
  points_total: Math.round(usdTotal * 100 * 1.15), retail_usd: 5950, source: 'redweek', source_url: `https://www.redweek.com/posting/${id}`, source_ref: `redweek:${id}`,
  posted_at: '2026-11-09T09:00:00Z', seen_at: '2026-11-09T11:50:00Z', ...over });
const GATE = { rooms, minNightly: 40, maxPlausibleNightly: 1500 };
const OPTS = { since: Date.parse('2026-11-08T12:00:00Z'), now: NOW2, settings: SETTINGS, catalog, cfg: GATE, cap: 3 };

test('bestWeeks: posted since the last digest, seen lately, not started, a price a week can have, and good by the SCOUT\'s gate (like-for-like public rate, and no dearer than the Circle\'s own); best first, capped, with the leftovers counted', () => {
  const rows = [
    rwRow('R1', 940), rwRow('R2', 700), rwRow('R3', 800), rwRow('R4', 900),   // 64%, 73%, 69%, 65% under the like-for-like $2,591; all within the Circle's own $945
    rwRow('DEAR', 1550),                                                     // "74% under" the flat $5,950 stored on the row, but dearer than the Circle's own $945
    rwRow('OLD', 700, { posted_at: '2026-11-07T09:00:00Z' }),                // posted before the last digest
    rwRow('STALE', 700, { seen_at: '2026-11-06T09:00:00Z' }),                // not seen for over 48 h
    rwRow('GONE', 700, { from_date: '2026-11-05', to_date: '2026-11-12' }),  // already started
    rwRow('CHEAP', 70),                                                      // $10 a night: parsed fine, cannot be true
    rwRow('IMPOSSIBLE', 14000),                                              // $2,000 a night
  ];
  const r = bestWeeks(rows, OPTS);
  assert.deepEqual(r.weeks.map((w) => w.url.split('/').pop()), ['R2', 'R3', 'R4'], 'best first, capped at 3');
  assert.equal(r.total, 4, 'four passed the gate; one was left out by the cap');
  assert.equal(r.skipped, 2, 'the two impossible prices are counted, not silently dropped');
  assert.equal(r.left, 1, 'the week dearer than the Circle\'s own rate is counted as left out');
  assert.equal(r.stale, 1, 'a week not seen for over 48 hours is counted too, not silently dropped');
  const w = r.weeks[0];
  assert.equal(w.resort, 'Marriott’s Aruba Surf Club');
  assert.equal(w.unit, 'Studio Queen, Garden'); assert.equal(w.sleeps, 4); assert.equal(w.source, 'redweek');
  assert.ok(Math.abs(w.usdTotal - 700) < 0.01, 'the owner\'s dollars, got back from the points');
  assert.equal(Math.round(w.retail), 2591, 'the like-for-like public rate, not the stored flat 5,950');
  assert.equal(w.ourPrice, 945);
  assert.equal(Math.round(w.pct * 100), 73);
  assert.equal(w.seenMs, Date.parse('2026-11-09T11:50:00Z'));
  assert.deepEqual(bestWeeks([], OPTS), { weeks: [], total: 0, skipped: 0, left: 0, stale: 0 });
});

test('a board week says how it compares with the Circle\'s own rate, and is honest when it is the dearer one', () => {
  const w = bestWeeks([rwRow('R2', 700)], OPTS).weeks[0];
  const cheap = weekItem(w, NOW2);
  assert.match(cheap.lines.join(' '), /Circle's own rate for those nights is \$945, so this is \$245 under it/);
  assert.equal(cheap.note, 'for the week, 73% under the public rate');
  const dear = weekItem({ ...w, usdTotal: 1550, usdNightly: 221 }, NOW2);
  assert.match(dear.lines.join(' '), /the Circle's own rate is \$945, which is lower, so this is under the public rate but not a bargain for us/);
});

test('the digest carries RedWeek: its best weeks with their links, the rest counted, and still goes when the scout found nothing; no empty "0 deals" lead', () => {
  const weeks = bestWeeks([rwRow('R2', 700), rwRow('R3', 800)], OPTS).weeks;
  const m = digestMail([], NOW2, weeks, { more: 5, left: 2 });
  assert.match(m.subject, /^Circle deal scout: 2 worth a look, Nov 9$/);
  assert.match(m.text, /^RedWeek weeks the watcher put on the board since the last note, best first:/, 'no "0 deals" line when there are none');
  assert.doesNotMatch(m.text, /\n\n\n/, 'no blank gaps');
  assert.ok(m.text.indexOf('R2') < m.text.indexOf('R3'), 'best first in the plain text');
  assert.match(m.text, /https:\/\/www\.redweek\.com\/posting\/R2/);
  assert.match(m.text, /5 more RedWeek weeks are on the board/);
  assert.match(m.text, /2 other new RedWeek weeks are left out/);
  assert.ok(m.html.indexOf('R2') < m.html.indexOf('R3'));
  assert.equal((m.html.match(/<a href="https:\/\/www\.redweek\.com/g) || []).length, 2, 'one button each');
  assert.match(m.html, /5 more on the board/);
  assert.match(m.html, /2 other new RedWeek weeks are left out/);
  assert.match(m.html, /That was then: it has to be checked again/);
  assert.doesNotMatch(m.html + m.text, /\bavailable\b|\bconfirmed\b|sold out|verified/i);
});

/** The digest step with a stub board: the marker only moves when the mail really went. */
function stage({ rows = [], settings = SETTINGS, readFails = false, sendFails = false } = {}) {
  const sent = [], lines = [];
  const circle = { settings: async () => settings, boardWeeks: async ({ since }) => { if (readFails) throw new Error('board said 503'); return rows.filter((r) => Date.parse(r.posted_at) > since); } };
  const send = async (m) => { if (sendFails) throw new Error('smtp said no'); sent.push(m); return { subject: m.subject, log: [] }; };
  const run = (state, over = {}) => digest({ circle, state, catalog, cfg: { shadow: true, ...GATE }, now: NOW2, log: (l) => lines.push(l), dry: false, send, pass: 'x', ...over });
  return { run, sent, lines };
}
test('digest(): RedWeek goes in, the since-marker moves only after the mail went, and a failed read is said, never read as "none"', async () => {
  const rows = [rwRow('R2', 700), rwRow('R3', 800)];
  // first ever digest: no marker, so the best current weeks go
  let st = emptyState(), g = stage({ rows });
  let r = await g.run(st);
  assert.equal(g.sent.length, 1);
  assert.match(g.sent[0].subject, /2 worth a look/);
  assert.ok(g.sent[0].html && g.sent[0].text);
  assert.equal(st.redweekDigestAt, NOW2, 'the marker moved because the mail went');
  // the next morning: nothing was posted since, so nothing is sent, and the marker still moves forward
  g = stage({ rows }); st.redweekDigestAt = NOW2;
  r = await g.run(st, { now: NOW2 + 864e5 });
  assert.equal(g.sent.length, 0);
  assert.equal(st.redweekDigestAt, NOW2 + 864e5);
  // a week posted since the marker: sent alone, RedWeek only
  g = stage({ rows: [...rows, rwRow('R9', 600, { posted_at: '2026-11-10T20:00:00Z', seen_at: '2026-11-11T11:50:00Z' })] });
  r = await g.run(st, { now: NOW2 + 2 * 864e5 });
  assert.equal(g.sent.length, 1);
  assert.match(g.sent[0].text, /R9/); assert.doesNotMatch(g.sent[0].text, /posting\/R2/);
  // the mail fails: the marker stays, so the weeks are not lost
  const keep = st.redweekDigestAt;
  g = stage({ rows: [rwRow('R5', 650, { posted_at: '2026-11-11T20:00:00Z', seen_at: '2026-11-12T11:50:00Z' })], sendFails: true });
  r = await g.run(st, { now: NOW2 + 3 * 864e5 });
  assert.equal(st.redweekDigestAt, keep, 'not moved');
  assert.equal(r.failed.length, 1);
  // the board cannot be read: said in the log, counted as a failure, marker untouched, and the scout deals still go
  const d = { src: 'vakaymood', first: NOW2, last: NOW2 + 3 * 864e5 - 3600e3, cls: 'great', pct: 0.4, onBoard: true, url: 'https://v.test/3', find: { source: 'vakaymood', resortName: 'Test Beach Resort', unit: '1BR', from: '2026-12-20', to: '2026-12-27', nights: 7, usdTotal: 2000, usdNightly: 286, retailPrice: 3300, fees: 0, url: 'https://v.test/3' } };
  const st2 = emptyState(); st2.items.d = d; st2.redweekDigestAt = keep;
  g = stage({ readFails: true });
  r = await g.run(st2, { now: NOW2 + 3 * 864e5 });
  assert.equal(g.sent.length, 1, 'the scout\'s own deal still goes');
  assert.ok(g.lines.some((l) => /could not read RedWeek's weeks from the board \(board said 503\)/.test(l)));
  assert.equal(r.readFailed, true);
  assert.equal(st2.redweekDigestAt, keep);
  // a dry run changes nothing
  const st3 = emptyState(); g = stage({ rows });
  await g.run(st3, { dry: true });
  assert.equal(g.sent.length, 0); assert.equal(st3.redweekDigestAt, undefined);
});

// ---------------------------------------------------------------- "Circle weeks right now" (9 Nov 2026: Victor wants to see the new look with real weeks)
const gw2 = (id, usd, over = {}) => rwRow(id, usd, over);
test('weeksMail: Interval first and honest when it has none, then RedWeek best first and VakayMood, each with its button; counts of what is on the board in the subject; what was left out is said', () => {
  const settings = SETTINGS;
  const wk = (rows, src, cap = 6) => { const r = bestWeeks(rows, { since: 0, now: NOW2, settings, catalog, cfg: GATE, cap }); return { ...r, live: rows.length }; };
  const rw = wk([gw2('R2', 700), gw2('R3', 800), gw2('DEAR', 1550)]);
  const vk = wk([gw2('VK1', 900, { source: 'vakaymood', source_ref: 'vakaymood:VK1', source_url: 'https://vakaymood.com/listings/vk1' })]);
  const m = weeksMail({ redweek: rw, vakaymood: vk, interval: { weeks: [], live: 0, lastPostedAt: '2026-10-26T03:38:37Z' }, now: NOW2 });
  assert.equal(m.subject, 'Circle weeks right now: 0 Interval, 3 RedWeek, 1 VakayMood, Nov 9');
  assert.match(m.text, /No Interval weeks on the board/);
  assert.match(m.text, /The last Interval week was posted on Oct 25, 23:38 Aruba time/);
  assert.match(m.text, /one week at a time/);
  assert.ok(m.text.indexOf('INTERVAL') < m.text.indexOf('REDWEEK') || m.text.indexOf('-- Interval --') < m.text.indexOf('-- RedWeek, best first --'), 'Interval comes first');
  assert.ok(m.html.indexOf('Interval') < m.html.indexOf('RedWeek, best first') && m.html.indexOf('RedWeek, best first') < m.html.indexOf('VakayMood'));
  assert.ok(m.html.indexOf('posting/R2') < m.html.indexOf('posting/R3'), 'best first');
  assert.equal((m.html.match(/<a href=/g) || []).length, 3, 'one button per week: two RedWeek, one VakayMood; none for the Interval note');
  assert.match(m.html, /1 other RedWeek week is left out|1 RedWeek week .*left out/);
  assert.doesNotMatch(m.html + m.text, /\bavailable\b|\bconfirmed\b|sold out|verified/i);
  assert.doesNotMatch(m.subject, /[^\x20-\x7e]/);
  // with an Interval week on the board it is shown as a week price, and the "no weeks" card is gone
  const iv = weeksMail({ redweek: rw, vakaymood: vk, now: NOW2, interval: { live: 1, lastPostedAt: '2026-11-09T10:00:00Z', weeks: [{ resort: 'Radisson Blu Aruba', unit: '', sleeps: null, from: '2026-12-01', to: '2026-12-08', nights: 7, usdTotal: 633.46, usdNightly: 90.49, retail: 0, source: 'interval', seenMs: NOW2 - 3600e3, url: 'https://vip.intervalworld.com/x' }] } });
  assert.match(iv.subject, /1 Interval, 3 RedWeek/);
  assert.doesNotMatch(iv.text, /No Interval weeks/);
  assert.match(iv.text, /\$633/);
  assert.match(iv.text, /whole weeks/);
  assert.doesNotMatch(iv.text, /\$90 a night/);
});

test('weeksNow(): reads the board, mails Victor the one list, says nothing is sent on a dry run, and a board it cannot read is an error, not an empty list', async () => {
  const rows = [rwRow('R2', 700), rwRow('R3', 800), rwRow('OLD', 700, { seen_at: '2026-11-04T09:00:00Z' }), rwRow('VK1', 900, { source: 'vakaymood', source_ref: 'vakaymood:VK1', source_url: 'https://vakaymood.com/listings/vk1' })];
  const sent = [];
  const circle = { settings: async () => SETTINGS, boardWeeks: async () => rows, lastPostedAt: async () => '2026-10-26T03:38:37Z' };
  const send = async (m) => { sent.push(m); return { subject: m.subject, log: [] }; };
  const r = await weeksNow({ circle, catalog, cfg: { shadow: true, ...GATE }, now: NOW2, log: () => {}, dry: false, send, pass: 'x' });
  assert.equal(r.length, 1); assert.equal(r.failed.length, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'Circle weeks right now: 0 Interval, 3 RedWeek, 1 VakayMood, Nov 9');
  assert.ok(sent[0].html && sent[0].text);
  assert.match(sent[0].text, /1 week .*last seen more than two days ago/, 'the stale one is mentioned, not silently left out');
  sent.length = 0;
  await weeksNow({ circle, catalog, cfg: { shadow: true, ...GATE }, now: NOW2, log: () => {}, dry: true, send, pass: 'x' });
  assert.equal(sent.length, 0, 'a dry run sends nothing');
  await assert.rejects(weeksNow({ circle: { ...circle, boardWeeks: async () => { throw new Error('board said 503'); } }, catalog, cfg: { shadow: true, ...GATE }, now: NOW2, log: () => {}, dry: false, send, pass: 'x' }), /board said 503/);
});

// 9 Nov 2026: the fare watch sends through here too, and a flight alert must not arrive from "Inner Hotel Circle deal scout".
test('the From name is the Circle\'s by default, can be set by the caller, and stays plain ASCII on one line whatever it is given', () => {
  const base = { from: VICTOR, to: VICTOR, subject: 'Flights', text: 't', date: new Date('2026-11-09T12:00:00Z'), id: 'x1' };
  const fromLine = (m) => m.split('\r\n').find((l) => /^From:/.test(l));
  assert.equal(fromLine(buildMessage(base)), `From: Inner Hotel Circle deal scout <${VICTOR}>`, 'unchanged for Circle mail');
  assert.equal(fromLine(buildMessage({ ...base, fromName: 'Muddy' })), `From: Muddy <${VICTOR}>`);
  assert.equal(fromLine(buildMessage({ ...base, fromName: 'Müddy' })), `From: Muddy <${VICTOR}>`, 'accents folded, never sent raw');
  const hostile = buildMessage({ ...base, fromName: 'Muddy\r\nBcc: x@y.z', html: '<p>h</p>' });
  assert.equal(hostile.split('\r\n').filter((l) => /^From:/.test(l)).length, 1);
  assert.ok(!hostile.split('\r\n').some((l) => /^Bcc:/i.test(l)), 'a line break in the name cannot add a header');
  assert.equal(fromLine(buildMessage({ ...base, fromName: 'Muddy <evil@x.z>, "Boss"' })), `From: Muddy evilxz Boss <${VICTOR}>`, 'nothing that could add an address or break the name');
  assert.equal(fromLine(buildMessage({ ...base, fromName: '☃☃' })), `From: Inner Hotel Circle deal scout <${VICTOR}>`, 'a name with nothing ASCII in it falls back to the default');
  assert.equal(asciiName('  Muddy   Mail  '), 'Muddy Mail');
});
test('sendMail puts the name on the wire', async () => {
  for (const [fromName, want] of [[undefined, /^From: Inner Hotel Circle deal scout </m], ['Muddy', /^From: Muddy </m]]) {
    const { sock, written } = fakeSmtp();
    await sendMail({ to: VICTOR, subject: 'Flights', text: 'plain', fromName, pass: 'x', connect: () => sock, upgrade: () => sock });
    assert.match(written.join(''), want);
  }
});

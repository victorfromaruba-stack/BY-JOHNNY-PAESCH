// Putting finds on the board: judge them, post the new ones, move the last-seen clock on the ones
// that were already there.
//
// This used to be the end of pass() in index.mjs. It is a module of its own because a second door
// now leads to it: a member's tap can read Interval (interval-scan.mjs) and what that read finds
// has to be judged by the same rules and posted through the same post_deal as a RedWeek week —
// same floor, same ceiling, same dedupe, same seen_at — rather than by a copy of them.
//
// Nothing here is new. It moved, and `CFG` and `DRY` became arguments.

import { worthPosting, asDeal, resolveStay, capPerResortMonth, dedupeKey } from './judge.mjs';
// Re-checking every live week against its source (verify.mjs decides; this acts).
import { planVerify } from './verify.mjs';
import { isStale, overCeiling, ceilingWords } from '../js/core/freshness.js';

/**
 * Move the last-seen clock on the weeks this pass found on the page again.
 *
 * A row on the board carries two times: when it was first posted here, and when it was last
 * seen where it lives. The board shows the second one, and after two days it says it out loud —
 * "Last seen 3 days ago. Victor looks again before he books" (js/views/deals.js). The watcher
 * sweeps RedWeek every half hour and confirms these same weeks are still on the page, and until
 * now it wrote nothing when it did: anything already posted was skipped and that was the end of
 * it. So seen_at stayed at first sighting for ever, and since RedWeek is 78 of the 85 weeks on
 * the board, most of the board was telling members it was older than it is — about weeks the
 * watcher had confirmed forty-eight times that day. A row that is wrong about its own age is
 * worse than no row at all: browsing without having to ask is the entire point of the board.
 *
 * This is the watcher's half of a rule the Grab path already keeps. ingest-deal writes
 * `{ seen_at: now }` the moment it meets a week it has posted before (supabase/functions/
 * ingest-deal/index.ts). Two writers of one column, one rule, and only one of them kept it.
 *
 * Live rows only. A week Victor has taken down is not a listing any more, and a retired row
 * with a moving clock would read as alive in the Desk's own lists.
 *
 * It counts what came BACK, not what it asked for. The watcher signs in as an ordinary member —
 * the bot account holds no role and there is no service key on the VPS — and `deals` is behind
 * row-level security. An update that no policy allows does not fail loudly: Postgres filters the
 * rows away and PostgREST answers with nothing changed. Counting the rows the database returns
 * is the difference between a log line that is true and one that merely reads well.
 */
export async function refreshSeen(circle, refs, seenAt = () => undefined) {
  if (!refs.length) return { asked: 0, moved: 0, said: '' };
  const now = new Date().toISOString();
  let moved = 0, said = '';
  // `seenAt(ref)` is when the source's page was actually read, where that is not now: a RedWeek page the VPS
  // fetched at 05:50 and this box read at 06:00 was seen at 05:50. Weeks with the same time go in one request.
  const byTime = new Map();
  for (const r of refs) { const t = seenAt(r) || now; (byTime.get(t) || byTime.set(t, []).get(t)).push(r); }
  // In batches: a pass can see a hundred weeks again, and a URL is not the place to put a
  // hundred references at once.
  const batches = [];
  for (const [at, list] of byTime) for (let i = 0; i < list.length; i += 50) batches.push({ at, batch: list.slice(i, i + 50) });
  for (const { at, batch } of batches) {
    // JSON.stringify quotes each reference the way PostgREST wants them inside in.(…), so a
    // reference carrying a comma cannot become two.
    const list = encodeURIComponent(batch.map(r => JSON.stringify(String(r))).join(','));
    const res = await circle.call(`/rest/v1/deals?status=eq.live&source_ref=in.(${list})&select=source_ref`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', prefer: 'return=representation' },
      body: JSON.stringify({ seen_at: at }),
    });
    if (!res.ok) {
      said = `the Circle answered ${res.status}: ${String(await res.text().catch(() => '')).slice(0, 160)}`;
      break;
    }
    const rows = await res.json().catch(() => []);
    moved += Array.isArray(rows) ? rows.length : 0;
  }
  return { asked: refs.length, moved, said };
}

/**
 * Judge `found` against `catalog` and post what is worth posting. Returns `{ found, posted, refreshed }`.
 * `found` rows already carry a `stayId` when the caller knows the place (a scan of one resort does);
 * the rest are placed by name.
 */
export async function judgeAndPost({ circle, found, catalog, cfg, log, dry = false }) {
  // Attach the live catalog row by name, because ids differ between the bundled catalog and
  // the database. A find that cannot be placed can never be posted — a deal must belong to a
  // stay — so the Interval ones are named in the log for Victor to add in the Desk.
  if (catalog) for (const f of found) f.stayId = resolveStay(f, catalog);
  const ivUnplaced = found.filter(f => f.source === 'interval' && !f.stayId);
  if (ivUnplaced.length) {
    const names = [...new Set(ivUnplaced.map(f => f.resortName || f.ourName || '(no name read)'))].slice(0, 8);
    log(`Interval: ${ivUnplaced.length} week${ivUnplaced.length === 1 ? '' : 's'} at places not in the catalog — add them in the Desk to see them here: ${names.join('; ')}`);
  }
  const good = capPerResortMonth(found.filter(f => worthPosting(f, catalog, cfg)), cfg.maxPerResortMonth);
  const ivGood = good.filter(f => f.source === 'interval').length;
  log(`${found.length} found, ${good.length} worth posting — ${ivGood} from Interval (every one at our places), ${good.length - ivGood} owner week${good.length - ivGood === 1 ? '' : 's'}`
    + (cfg.mustBeatOurs ? ` at least ${Math.round(cfg.beatBy * 100)}% under the public rate` : '')
    + `, cheapest ${cfg.maxPerResortMonth} a resort a month`);

  if (dry) {
    log('dry run — nothing is posted');
    for (const f of good.sort((a, b) => (a.usdNightly || 0) - (b.usdNightly || 0)).slice(0, 30)) {
      log(`  ${f.source.padEnd(8)} ${f.from} → ${f.to}  ${String(f.nights).padStart(2)}n  $${String(f.usdNightly).padStart(7)}/n  $${String(f.usdTotal).padStart(7)}${f.retailPrice ? `  public $${f.retailPrice}` : ''}${f.saves ? `  vs ours ${f.saves > 0 ? '−' : '+'}$${Math.abs(f.saves)}` : ''}  ${f.unit || f.unitCode || ''}`);
    }
    return { found: good, posted: 0 };
  }

  if (!circle) { log('no CIRCLE_URL set — nothing to post to. Use --dry, or fill in .env.'); return { found: good, posted: 0 }; }
  // Points are all-in at the Circle's own two numbers. Posting without them would put a week on
  // the board fifteen per cent cheaper than the website shows the same week — so no settings,
  // no posts.
  let settings;
  try { settings = await circle.settings(); }
  catch (err) { log(`could not read the Circle's settings (${err.message}) — nothing posted this pass`); return { found: good, posted: 0 }; }
  const already = await circle.knownRefs();
  let posted = 0;
  // The weeks this pass met on the page that are already on the board. Meeting one again is
  // news — it is the whole difference between "posted on Monday" and "still there this
  // morning" — so it is no longer thrown away with the `continue`.
  const seenAgain = new Set();
  const seenAtOf = new Map();            // sourceRef -> when its page was read, for a source that is read somewhere else (RedWeek via the VPS)
  for (const f of good) {
    const deal = asDeal(f, cfg, settings);
    if (!deal) { log(`  could not price ${f.source} ${f.from} at ${f.resortName || f.ourName || '?'} — skipped`); continue; }
    // The members' ceiling (Victor, 26 Nov 2026): over $250 a night before the share never goes up (js/core/freshness.js).
    if (overCeiling(deal, settings)) { log(`  not posted ${deal.sourceRef}: ${ceilingWords(deal, settings)}`); continue; }
    if (already.refs.has(deal.sourceRef) || already.weeks.has(dedupeKey(deal))) {
      // Only ever by the source's own reference. A week matched on the WEEK key is the same
      // week standing on somebody else's page — an owner lists on RedWeek and on VakayMood
      // alike — and the row on the board belongs to that other page, which this pass never
      // read. Moving its clock would be the app saying it had seen something it had not.
      if (deal.sourceRef && already.refs.has(deal.sourceRef)) { seenAgain.add(deal.sourceRef); if (f.seenAt) seenAtOf.set(deal.sourceRef, f.seenAt); }
      continue;
    }
    try {
      await circle.post(deal); posted++;
      already.refs.add(deal.sourceRef); already.weeks.add(dedupeKey(deal));
      log(`  posted ${deal.title} ${deal.from} $${deal.usdTotal} → ${deal.pointsTotal} pts`);
    } catch (err) { log(`  could not post ${deal.sourceRef}: ${err.message}`); }
    await new Promise(r => setTimeout(r, 400));
  }
  log(`${posted} new on the board`);

  const clocks = await refreshSeen(circle, [...seenAgain], (ref) => seenAtOf.get(ref));
  const weeks = (n) => `${n} week${n === 1 ? '' : 's'}`;
  if (clocks.said) {
    log(`  ${weeks(clocks.asked)} were on the page again — their last-seen clocks were NOT moved: ${clocks.said}`);
  } else if (clocks.moved) {
    log(`  ${weeks(clocks.asked)} seen again — ${clocks.moved} last-seen clock${clocks.moved === 1 ? '' : 's'} moved`);
  } else if (clocks.asked) {
    // Say the true thing rather than the tidy one. Zero rows came back changed, and from here
    // there is no way to tell whether those rows have stopped being live or whether nothing
    // grants this account the write — `deals` carries a read policy and, as supabase/schema.sql
    // stands, no write policy that would let the watcher move seen_at.
    log(`  ${weeks(clocks.asked)} seen again — 0 clocks moved. Either those rows are no longer live, or nothing has granted this account the write — supabase/migrations/20261022_stay_taps.sql does, and has to be pasted into the SQL editor once; until then the board shows them at their first sighting.`);
  }
  return { found: good, posted, refreshed: clocks.moved };
}

// ---------------------------------------------------------------- re-checking the board
const missingMigration = (e) => e?.code === 'PGRST202' || e?.status === 404;

/**
 * Compare every live week with what its source shows now, and act on the difference: move the last-seen
 * clock on the ones still there, reprice the ones whose price changed, retire the ones that are rented,
 * gone or not credible, and retire anything a watched source has not shown for seven days (Victor, 22 Oct
 * 2026). `apply: false` (a --dry run) plans and says, and changes nothing. A resort that did not answer
 * contributes nothing. If the database does not have the functions yet (20261022_board_freshness.sql) the
 * re-check reports what it would do and does none of it.
 */
export async function verifyBoard({ circle, catalog, listings, okSlugs, full, apply, cfg, log, slugOf, outages = [], warn = (_k, t) => log(t) }) {
  const settings = await circle.settings();
  const rows = await circle.liveRows();
  const redweek = new Map(okSlugs.map((slug) => [slug, { ok: true, listings: listings.filter((l) => l.slug === slug) }]));
  const plan = planVerify({
    rows, redweek, settings, cfg, slugOf,
    dealOf: (l, stayId) => { const f = { ...l, stayId }; worthPosting(f, catalog, cfg); return asDeal(f, cfg, settings); },
  });
  const c = plan.counts;
  const aged = rows.filter((r) => isStale({ source: r.source, seenAt: r.seen_at, postedAt: r.posted_at }, Date.now(), undefined, outages)).length;
  log(`board: ${rows.length} live weeks — ${c.verified} checked against their source (${plan.seen.length} still listed), ${c.repriced} repriced, ${plan.retire.length} to take down${aged ? `, ${aged} not seen for 7 days (RedWeek's days out not counted)` : ''}`);
  for (const x of plan.retire.slice(0, 12)) log(`  take down ${x.ref} — ${x.why}`);
  for (const x of plan.reprice.slice(0, 12)) log(`  reprice ${x.ref}: ${x.was} -> ${x.points} points`);
  if (!apply) { log('  dry run — nothing changed'); return { verified: c.verified, repriced: c.repriced, retired: plan.retire.length + aged, applied: false }; }

  let repriced = 0, retired = 0, stale = 0, missing = false;
  for (const x of plan.reprice) {
    try { repriced += Number(await circle.reprice(x)) || 0; }
    catch (err) { if (missingMigration(err)) { missing = true; break; } log(`  could not reprice ${x.ref}: ${err.message}`); }
  }
  // The clocks go after the repricing, not before: reprice_deal stamps seen_at = now(), and a page read earlier
  // (RedWeek via the VPS) was seen when that copy was made, not now. A listing without a time of its own is now.
  const seenAtOf = new Map(listings.filter((l) => l.seenAt).map((l) => [`redweek:${l.externalId}`, l.seenAt]));
  const clocks = await refreshSeen(circle, plan.seen, (ref) => seenAtOf.get(ref));
  if (clocks.asked) log(`  ${clocks.asked} week${clocks.asked === 1 ? '' : 's'} still listed — ${clocks.moved} last-seen clock${clocks.moved === 1 ? '' : 's'} moved${clocks.said ? ` (${clocks.said})` : ''}`);
  const byWhy = new Map();
  for (const x of plan.retire) (byWhy.get(x.why) || byWhy.set(x.why, []).get(x.why)).push(x.ref);
  for (const [why, refs] of byWhy) {
    if (missing) break;
    try { retired += Number(await circle.retireGone(refs, why)) || 0; }
    catch (err) { if (missingMigration(err)) { missing = true; break; } log(`  could not take down ${refs.length} week${refs.length === 1 ? '' : 's'} (${why}): ${err.message}`); }
  }
  if (!missing) {
    try { stale = Number(await circle.retireStale(7)) || 0; if (stale) log(`  ${stale} week${stale === 1 ? '' : 's'} not seen for 7 days taken down`); }
    catch (err) { if (missingMigration(err)) missing = true; else log(`  could not take down the weeks not seen for 7 days: ${err.message}`); }
  }
  if (missing) {
    warn('freshness', 'board: the database has no retire_deals_gone / retire_stale_deals / reprice_deal yet — paste supabase/migrations/20261022_board_freshness.sql into the SQL editor. Until then a re-check says what it would do and changes nothing.');
    return { verified: c.verified, repriced: 0, retired: 0, applied: false };
  }
  const out = { verified: c.verified, repriced, retired: retired + stale, applied: true };
  if (full) { try { await circle.markBoardChecked(out); } catch (err) { if (!missingMigration(err)) log(`  could not record the check (${err.message})`); } }
  return out;
}


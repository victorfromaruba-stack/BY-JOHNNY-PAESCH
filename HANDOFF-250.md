# HANDOFF: Circle $250 a night members' ceiling (brief agency/briefs/circle-250-ceiling-2026-12-04.md)
Written 4 Dec ~03:45 AST by the first builder at 165k context. ctx job name: circle-250-ceiling.

## Findings (checked live, read-only)
- Live board right now: 19 live watched rows, ALL RedWeek, ALL over $250 a night: cheapest $276 base / $317.40 all in,
  dearest $619 / $712. settings: points_per_dollar 100, service_rate 0.15. Zero live Interval rows.
  => retiring "live rows above $250" empties Stays until Interval posts weeks. Probe: node /tmp/c250/probe.mjs (read-only).
- Ian's live code is /root/circle/circle/supabase/functions/concierge (main). /root/circle-concierge is a stale
  worktree on branch ian-loose-ends (22 Oct), fully merged into main, concierge folder identical. Edit Ian in main.
  Its skill copy is also stale (still says "3 sign-ins per day", lacks the 9 Nov by-week box).
- The DB trigger 20261118_deal_price_sane.sql was NEVER applied: Victor stopped it (INBOX line ~817). Do not add SQL.
- In code the $1,500 is PER NIGHT ("cannot be true", judge.mjs implausiblyDear, compare.ts CEILING_NIGHTLY,
  verify.mjs), not a total. Kept unchanged. The brief calls it "the $1,500 total cap": say so in the report.
- Watcher = hunto-watcher.service, WorkingDirectory /root/circle/circle/watcher (main). Restart needed for watcher
  code; never 21:45-22:30 AST. WATCH_INTERVAL_SCAN=1 in .env (tap scan on).
- /root/circle main is 13 commits ahead of origin/main: a Pages push ships those too.
- "Interval tap path" = intervalNudge.js (premanifest-bot, cron 5 7 * * *) pushes Victor
  https://victorfromaruba-stack.github.io/BY-JOHNNY-PAESCH/circle/#/stays ; opening Stays calls record_board_tap,
  the watcher's tap handler reads Interval (taps.mjs / interval-scan.mjs). Watcher journal since 26 Nov shows
  "0 from Interval" every pass and "(the last attempt was refused, 32 times in a row)". Check the link loads the right
  page WITHOUT signing into the Circle or Interval: signing into the Circle and opening Stays records a board tap and
  can start an Interval sign-in, which is exactly what we must never script.

## Decisions taken
- Ceiling is on the ALL-IN price a night = points a night / points_per_dollar (share included): the figure the Stays
  card ("$X a night · all in", deals.js usdNight) and Ian (per_night_usd) show. $250.00 = 25,000 pts/night passes,
  25,001 is refused. Base dollars would let members see up to $287.50.
- Watched sources only (redweek, interval, vakaymood), like the 7-day rule and the floor/cap: a rate Victor types
  himself is his call.
- One definition: js/core/freshness.js (imported by the app and the watcher) exports MEMBERS_MAX_NIGHTLY_USD and
  overCeiling(d, pointsPerDollar); Ian mirrors it in compare.ts with a test holding the two (existing precedent).
- Retire through retire_deals_gone (existing function), reason starting "out of range".

## Plan / status (stopped at 182k context, 4 Dec ~03:55 AST; nothing committed, nothing pushed, watcher NOT restarted)
- [x] freshness.js: MEMBERS_MAX_NIGHTLY_USD, overCeiling(d, ppd), ceilingWords(d, ppd) (end of file)
- [x] store.js liveDeals(): && !overCeiling(d, this.settings?.pointsPerDollar); import added line 10
- [x] verify.mjs planVerify: final loop retires over-ceiling rows (kind 'range', why "out of range: $X a night all in,
      over the members' $250"); RedWeek loop retires instead of repricing above it; header comment updated
- [x] board.mjs judgeAndPost: after asDeal, over-ceiling deals are logged "not posted ..." and skipped
- [x] compare.ts MEMBERS_MAX_NIGHTLY_USD + dealFacts over_ceiling (exact points); tools.ts boardFacts filters it
- [x] tests appended: js/core/freshness.test.mjs (app + Store.liveDeals, 22/22 pass), watcher/verify.test.mjs (new
      boundary test), concierge.test.ts (boundary + mirror; NOT run yet: deno test in supabase/functions/concierge)
- [ ] FIX: watcher/verify.test.mjs was 17 pass / 2 fail before (tests 7 and 11, pre-existing) and is 13 pass / 7 fail
      now. The 5 new failures (tests 1-5) are old fixtures whose rows sit over $250 all in (the Surf Club RedWeek page),
      so they now retire as 'range' ("expected 2 retired, actual 5"). They test clocks/rented/absent, not price. Either
      bring those fixture rows' points under 25,000 a night, or give overCeiling a third arg (ceiling, default 250) and
      let planVerify take cfg.membersCeiling for those old tests only. Production must stay at 250. Then run the whole
      watcher suite (cd watcher && node --test) and Ian's (deno test), before/after counts in the report.
- [ ] three skill copies: same rule paragraph under "Freshness" (re-check bullet)
- [ ] retire the 19 (dry list, then retireGone), restart watcher outside 21:45-22:30
- [ ] tap path: curl -sI the Stays URL + headless 390px load, no sign-in
- [ ] commit on main, DO NOT push; one-line Pages question in the report

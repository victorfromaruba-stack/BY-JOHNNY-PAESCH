# The Circle's watcher

Checks RedWeek for weeks at the places the Circle uses, and puts anything that undercuts the
resort's public rate on the board — so Victor and Ian can book it the same day.

It does not check Interval, and that is a decision rather than an unfinished job — see
*Interval, and where it stops*.

Runs on the main server (the box named `Victor`) as `hunto-watcher.service`, in `/root/circle/circle/watcher`,
since 22 Oct 2026. Victor's VPS (100.122.79.25) only fetches RedWeek's pages twice a day (`vps/fetch.mjs`) for
the watcher to pull. Nothing about the watcher lives in this repository except the code: every credential is read
from `.env` and the locked box on the server. Node does not reload code: after changing a `.mjs` file here,
`systemctl restart hunto-watcher` (a restart does not re-read RedWeek, and taps and scan state are on disk).

## What it does

Two rules, and they are different on purpose. **Every Interval Getaway week at a place in the
catalog goes on the board**, whatever it costs — Interval is the Circle's own channel and a week
there is news. **A RedWeek week goes up only when the owner's ask is well under the resort's
public rate**, and only the cheapest few per resort per month. It used to compare RedWeek
against the Circle's own rate, which is anchored to a $90 Getaway that no owner will ever
undercut, and so in all its months of running it never posted a single thing.

**RedWeek** needs no login. Each listing carries its own data attributes — check-in, check-out,
nights, bedrooms, sleeps, view, price — so this reads structured values rather than guessing at
text. One request per resort, ten seconds apart (`WATCH_REDWEEK_PAUSE_SEC`), identifying itself in the user agent, twice a day (below).

**Interval** is Victor's account, and it needs a real browser — see *Interval needs a browser*
below for the three reasons, each read off the live site. Signing in is a form POST
(`j_username` / `j_password` to `/web/my/auth/login`, a Spring application), but the session
only survives if a JavaScript engine runs what comes back. The Getaway search sits behind that
login and is not reached from here — see *Interval, and where it stops*.

**Posting** happens as an ordinary account calling the same `post_deal` the Desk calls. There
is no service key on the VPS, and the account holds no role at all — `post_deal` lets a member
marked as a robot through on its own account. If the `.env` on the VPS were ever read by
somebody else, that password could post a deal, read the catalog and the board, read the member
list, and file a contribution in its own name that a human still has to confirm. It could not
mint a point, move money, change a member, or touch the catalog.

## Setting it up

```sh
git clone https://github.com/victorfromaruba-stack/BY-JOHNNY-PAESCH.git
cd BY-JOHNNY-PAESCH/circle/watcher
cp .env.example .env && nano .env          # fill it in
node index.mjs --once --dry                # find things, post nothing
```

Run the `--dry` pass first and read what it found.

Make the watcher an account before that: in the app, **Settings → Add an Insider**, name it
"Watcher", username `watcher`, and tick **This is a robot, not a person** — that one checkbox is
what keeps it out of the forty seats, out of the month close and off the front page, and what
lets it post a deal. Give it no roles.
Put the password it shows you straight into `CIRCLE_PASS` — a robot is not asked to change its
password on first use, because there would be nobody to ask.

One already exists on the live Circle, so this is only if you ever want a second.

Then, for real:

```sh
node index.mjs --once                      # one pass, posts what it finds
node index.mjs                             # forever: RedWeek at 06:00 and 18:00 Aruba time, member taps every 30 s
```

## Keeping it running

```ini
# /etc/systemd/system/hunto-watcher.service
[Unit]
Description=The Inner Hotel Circle watcher
After=network-online.target

[Service]
Type=simple
User=hunto
WorkingDirectory=/home/hunto/BY-JOHNNY-PAESCH/circle/watcher
ExecStart=/usr/bin/node index.mjs
Restart=always
RestartSec=60

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl enable --now hunto-watcher
journalctl -u hunto-watcher -f
```

The unit assumes a `hunto` user with the checkout in its home. On the box as it stands the
checkout is `/root/BY-JOHNNY-PAESCH`, so `User=root` and
`WorkingDirectory=/root/BY-JOHNNY-PAESCH/circle/watcher` — the `.env` and the pace file
(`.interval-pace.json`, below) live there too.

Needs Node 20 or newer. RedWeek and the posting path use nothing but the standard library.
Interval additionally needs Playwright and one browser (`npx playwright install firefox`); if it
is missing the watcher says so and carries on with RedWeek rather than dying.

## Interval, and where it stops

`INTERVAL_SEARCH_PATH` and `INTERVAL_SEARCH_FIELDS` are blank on purpose. They are not a
to-do, there is no recipe here for filling them in, and nobody should be asked to go and get
their shape off the live site.

**Blank is the stop.** A sign-in is one request a person could have made by hand. A search
path is what turns it into a sweep: with those two set, `getaways()` asks Interval for the
next fortnight and then the next four months, over and over, on a box nobody is watching.
That is the exact pattern Interval's bot management exists to catch, and the penalty in the
membership terms is termination, not a warning. The membership is Victor's own, and it is the
Circle's entire supply of cheap weeks — lose it and there is no board left to keep fresh.

Victor's call of 8 September (below) is that Interval is worth signing into. It is not a
decision to scan, and nothing here reads it as one.

So the watcher sweeps RedWeek, which needs no login, and Interval weeks reach the board the
way they already do — by a person who is on the page anyway:

- **Grab** (`circle/tools/grab.js`) — two taps put a whole results page up, move the clock on
  the weeks still there, and flag the ones that have gone.
- **The mail pipe** (`circle/supabase/functions/ingest-deal/gmail-forwarder.gs`) —
  confirmations post the weeks the Circle holds, cancellations take them down by themselves.
- **The reminder** (`circle/tools/check-interval.ics`) — a subscribed calendar that nudges him
  with the link four times a day.

Nothing watches Interval for the Circle. Somebody has to look, and the work worth doing is
making that look cost nothing, not finding a way around the door.

`interval.mjs` and `interval-browser.mjs` both stop with a plain message when the path is
unset, and the pass carries on with RedWeek — the log says what it is not doing. Both of those
messages still end "run `--dump` and send it over"; they are older than this section, and
`--dump` is a diagnostic for whether a sign-in landed (*How to tell whether it actually got
in*, below), not the next step in a job.

### Interval is off, and turning it on is a decision, not a setting

**The watcher ships RedWeek-only.** RedWeek needs no login, works today, and finds around 138
open weeks a pass across the six resorts. Interval is switched off unless `WATCH_INTERVAL=on`
is set deliberately — having `INTERVAL_USER` in `.env` is not enough.

Two things to weigh before turning it on, both of which land on Victor rather than on the code:

- **Interval's terms very likely prohibit automated collection of Getaways.** Worth ten minutes
  reading them. This is Victor's own membership; a breach costs him the membership, not us.
- **Repeatedly tripping bot management can get a real account flagged**, and an automated login
  that keeps failing is exactly that pattern.

Where the line sits, as this code draws it: sending back the site's own `OWASP_CSRFTOKEN` and
letting the page's own JavaScript run is *using the form as built*. Routing the traffic through
a residential address so it does not look like a datacenter is *circumventing a control the
site deliberately put up*. The first is here; the second was taken back out.

**Changed 22 Oct 2026, for one case.** Victor, told the penalty is termination of the VIP Gold
membership, allowed an Interval scan on a member's tap, with guardrails that are part of the
permission (the interval-board skill, "The line"). That scan signs in the way `iv-login.js` /
`iv-map.js` did on 17 Oct — the VIP host's own login page, **the proxy line from the locked box**
(Interval turns the server's own address away), the same launch switch, user agent and init script,
fixed waits — and adds nothing to it. See *A member opens a stay*. Everything in this section still
holds for anything that is not a member's tap: no timer signs in, and `--once` / `--dump` are by hand.

If Interval is turned on and the login keeps failing, the honest reading is that they do not
want this, and the answer is to stop rather than to try harder.

**Victor made the call on 8 September 2026: Interval stays on.** Both concerns above were put
to him, with the day's evidence — two sign-ins that did everything the form asks (consent
dismissed, CSRF token present, waiting room cleared, Radware's cookies minted) and were still
handed the signed-out page — and he chose to keep trying. That is his membership and his
decision; what the code decides is the pace.

### The pace of a refused sign-in

A refusal does not repeat every half hour for months. Each one doubles the wait before the
next attempt — one hour, two, four, eight, sixteen, then once a day (`WATCH_INTERVAL_RETRY_MAX_MIN`,
1440 by default) — and a sign-in that works puts the pace straight back to every pass. So an
account that is being told no hears it about six times on the first day and once a day after
that, and the log says on every pass what the pace is:

```
Interval: the sign-in was refused 3 times in a row — next try 2026-09-09 02:00 UTC, 187 min from now; RedWeek still runs every pass
```

The count and the next time live in `.interval-pace.json` next to `.env` (git-ignored), so a
restart of the service does not start the clock again. Only a refusal moves the pace: a
missing browser, or the search path that is unset on purpose, is reported as what it is and
waits nothing.
Running by hand — `--once` or `--dump` — is a deliberate attempt and always goes ahead,
whatever the pace says; it still counts, so the service sees it.

RedWeek runs every pass regardless. Nothing about Interval's answer touches the board it
already fills. Schedule and state are in `pace.mjs`, on trial in `pace.test.mjs`.

### Interval needs a browser. RedWeek does not.

Three things stand between a plain `fetch()` and the Getaway pages, each read off the live
site rather than guessed:

1. **The login answer has no `Location` header.** It has a script:
   `window.location.replace("https://vip.intervalworld.com/web/cs?a=0")`. A browser runs it.
2. **`JSESSIONID` is host-only, `path=/web`, set separately on `www` and on `vip`.** The
   session made at the front door is not the one the VIP host wants, and no correct cookie jar
   will send it there. Something has to establish a session on `vip`, and that something runs
   in the page.
3. **`__uzma`/`__uzmb`/`__uzmc`/`__uzmd`/`__uzme` are Radware Bot Manager**, minted by a
   JavaScript challenge. A client that never runs it never earns them, and gets a polite `200`
   carrying the signed-out page instead of an honest `401`.
4. **A correct password lands on a "Please wait…" page, not on the account.** It holds the
   browser while the bot layer finishes and then moves on — sometimes by itself, sometimes only
   when its Continue button is pressed. Navigating away too early leaves the session signed
   out, which looks identical to a wrong password.
5. **The site runs OWASP CSRFGuard.** `<script src="/web/csrf">` injects `OWASP_CSRFTOKEN`
   into every form and link *after* the page parses — it appears in the POST twice, in the
   query string and the body, and nowhere at all in the served HTML. A post without it is
   dropped silently and answered with the signed-out page. Reading the HTML and concluding
   "this form has no CSRF token" was my mistake; there is one, JavaScript puts it there.
6. **A cookie-consent panel covers the login form.** It is a fixed overlay, so an automated
   click on Sign In lands on the banner instead and the form is never submitted — which again
   looks identical to a wrong password. The banner is dismissed first (known handlers, then
   acceptance words inside something that mentions cookies), and if the click still cannot
   land the form is submitted through its own `requestSubmit()`, which runs Interval's
   `onSubmit="return submitOnce(this)"` where `form.submit()` would skip it.

The same credentials were signed in by hand and worked, so the password was never the problem
and (3) is established rather than inferred.

Two of those need a JavaScript engine. So **Interval is driven by Playwright**
(`interval-browser.mjs`) and **RedWeek stays on plain fetch** (`redweek.mjs`) — it needs no
login and already works, finding around 138 open weeks a pass.

```sh
WATCH_INTERVAL=on            # Interval is OFF unless this is set. See below.
WATCH_BROWSER=firefox        # or chromium; whichever is installed
WATCH_INTERVAL_MODE=browser  # the default. `fetch` uses the old plain-HTTP client.
```

If Playwright is missing the watcher says so and carries on with RedWeek rather than dying.

`interval.mjs` is kept, and not as a fallback that will work: its anonymous fetches are what
the dump compares against, and its parser is shared. It cannot hold an Interval session, and
its tests now say so out loud rather than pretending otherwise.

### Victor's account is served from a different host

Signing in happens at `vip.intervalworld.com/web/my/auth/loginPage` — the page Victor uses by hand
(the watcher began at `www.` until 22 Oct 2026, which is why it was never signed in on vip). The answer to the login POST carries **no
`Location` header** — it carries a script:

```js
function doRedirect() { window.location.replace("https://vip.intervalworld.com/web/cs?a=0"); }
```

A browser runs that and moves. Victor is VIP Gold, and VIP members are served from
`vip.intervalworld.com`. A `fetch()` client sees a plain 200, follows nothing, and keeps asking
`www.` for pages the session now lives on at `vip.` — which answers, cheerfully, with the
logged-out version. That was the bug.

The watcher now reads that redirect out of the page (`followTo`), goes there, and **moves its
origin** so everything afterwards is asked of that host. Signing in always starts back at
`www.` regardless of where the last session ended.

The cookie jar scopes cookies the way a browser does — name, domain and path — because
`JSESSIONID` is host-only with `path=/web` and each host has its own. An earlier version keyed
them on name alone, which sent `www`'s session to `vip` (something no browser would do) and then
let one overwrite the other. A redirect to anything that is not `*.intervalworld.com` is **not
followed** either, on both the HTTP and the script path.

None of which is enough on its own: the fetch client can now follow the move correctly and still
not hold a session, because `vip` wants its own and the bot layer is what grants it. That is
what the browser is for.

### How to tell whether it actually got in

Interval does not bounce an anonymous caller to the login page. It answers the very same URL,
200 and all, with the public version of the page. Verified against the live site with no
credentials:

| asked for | got | says |
|---|---|---|
| `/web/cs?a=1000` | 200, lands on `/web/my/home` | Sign In |
| `/web/my/home` | 200 | Sign In |
| `/web/my/info/benefits/getaways` | 200 | Sign In |

So the URL a login lands on proves nothing, and neither does an HTTP 200. `node index.mjs
--dump` — one run, started by a person, which signs in, saves the pages that session lands on
into `watcher/dump/` and stops — therefore fetches every page **twice**, once with the session
and once with a brand-new jar and no login, and writes both, with sizes, into
`02_what_happened.html`. If the two match, the password was not accepted. That file also
carries every hop with its status, its redirect and which cookies it set, so a failed run can
be read afterwards without another trip to the VPS. The saved pages are ordinary HTML and **no
password appears in any of them** — the trace records cookie *names* only.

It answers one question — did the sign-in land — and it is not a step towards switching the
Getaway search on. See *Interval, and where it stops*.

The login form itself, read off the live page: one form, `POST /web/my/auth/login`, fields
`j_username` / `j_password` / `_spring_security_remember_me`. It appears to carry **no CSRF
token**, and that appearance is wrong — see (5) above; the token is injected by JavaScript. The
password box is `maxlength="14"` and the login ID box `maxlength="33"` — a browser truncates
silently as you type, so if `INTERVAL_PASS` is longer than 14 characters the site has never
been shown that string. The watcher reads those limits off the form and refuses with a plain
message rather than reporting a wrong password.

Two suites, both stub-driven, no network and no credentials:

```sh
node --test judge.test.mjs   # the posting rules: Interval always, RedWeek under the public rate, the cap, all-in points
node --test pace.test.mjs    # how soon a refused Interval sign-in is tried again
node --test taps.test.mjs    # a member opens a stay: caps, quiet hours, RedWeek's full stops, the Grab nudge
node --test verify.test.mjs  # the re-check of the whole board, the 7-day rule's watcher half, the Stays-list tap
node --test interval-scan.test.mjs  # the Interval scan on a tap: caps, sign-in cap, session reuse, every full stop — stand-ins only
node session.test.mjs        # 48 assertions — the fetch client, cookie scoping, the host guard
node browser.test.mjs        # the browser client end to end; reads .env for WATCH_BROWSER, runs with whichever engine is downloaded, says what to install when none is
```

The ones that matter most: a refused login that still redirects to a normal page is reported
as **refused**; a redirect off Interval is never followed; `www`'s session cookie is never
sent to `vip`; and the password appears in none of the dumped files.

Every failure so far has looked the same from the outside — a polite 200 carrying the
signed-out page — which is why the dump now names which step it was: consent panel, form
submission, waiting room, or the session itself.

The browser suite covers all three shapes of holding page: one that moves on its own, one that
only moves when Continue is pressed, and one that never moves at all — which must be reported
as not-cleared rather than hanging a pass that runs unattended for months.

What no stub can prove is the Radware challenge itself, which only the real site issues.

## RedWeek: twice a day, and a day's wait when it does not answer

Victor, 22 Oct 2026: *"RedWeek can be scanned 2 times a day automatically"* — and, when RedWeek stopped
answering this server's address (every request timed out), *"Wait"*, not the proxy.

- **Two scans a day**, at `WATCH_REDWEEK_TIMES` (default `06:00,18:00`, Aruba time — `schedule.mjs`). Each one
  reads every resort (10 s between them), posts what is worth posting, and compares **every live RedWeek
  week** with what the page shows: seen again (clock moves), repriced, rented or gone (retired). The scan
  reports how many of the weeks worth posting check in within `WATCH_HORIZON_DAYS` (90) — it reads each
  resort's whole page, so that is what it says about, not a limit. A restart does not read RedWeek again: the
  loop reads only when the latest scheduled time was not served (`redweekScan` in `.taps-state.json`).
  `WATCH_EVERY_MIN` no longer sets this.
- **A tap reads no RedWeek.** Not a stay, not the Stays list, not a member's dates. It is served from the
  last scan, and says so: the journal ("the last read was at 06:00 Aruba time"), the stay page and the top of
  Stays ("RedWeek checked at 06:00"). The board pass a Stays-list tap asks for compares nothing with RedWeek:
  it applies the price floor and ceiling to every watched row and the seven-day rule, and the Interval scan
  does the rest.
- **A timeout is a block.** The first request that times out stops the rest of that pass and writes
  `.redweek-backoff.json` (`until` a day on, and why). Every RedWeek path — a scan, `--once`, anything — checks
  it first and skips RedWeek, with one line in the journal per pass, and never retries in a loop. When the day
  is up the next request is ONE probe: `robots.txt`, fetched fresh. Answered, the back-off is cleared and the
  read goes on; timed out, another day. Deleting the file ends it early. A 403, a challenge page or a
  disallowing `robots.txt` is still the older, harder stop (`.redweek-stop.json`).
- **A source being out stops its clock.** While RedWeek is backed off or stopped the watcher tells the
  database (`mark_source_unreachable`, with the last time it did answer), and the 7-day rule does not count
  those days against RedWeek rows — in `retire_stale_deals` and in the app (`freshness.js`, `source_outages`,
  `supabase/migrations/20261022_source_outage.sql`). No row's own "seen" time is altered. The top of Stays says
  *"RedWeek not reachable since 14:20; weeks shown as last seen"* until it answers again.

## RedWeek from the VPS

Since 22 Oct 2026 RedWeek no longer answers this server's address (above) and does answer Victor's VPS (Hetzner,
on the tailnet at `100.122.79.25`). Board #3 decided that the VPS **fetches** and the primary **pulls**:
`WATCH_REDWEEK_SOURCE=vps` in `.env`. The VPS holds no credential of the Circle's and does no parsing; this box
reads the raw pages with the same `parseRentals`, judges and posts as before, so nothing but public HTML crosses.

```
VPS  cron 05:50 and 17:50 Aruba  ->  /srv/redweek/fetch.mjs  ->  /srv/redweek/out/<UTC stamp>/{manifest.json, <slug>.html}
primary  06:00 and 18:00 scan    ->  rsync (read-only key)    ->  .vps-redweek/  ->  parseRentals  ->  judge, post, re-check the board
```

- **What the VPS asks** (`vps/fetch.mjs`, sharing `vps/rules.mjs` with `redweek.mjs`, so the two cannot differ): the same
  user agent (`WATCH_UA` / `WATCH_CONTACT`, set on neither box today, so none), the same resorts (`OUR_SLUGS`, the six
  with a catalog name), `robots.txt` first and obeyed, GET only, one page per resort, 10 s between resorts. A run is
  a directory `out/2026-10-23T09-50-03Z/` (UTC) that appears whole (written aside, then renamed), with a
  `manifest.json`: `runAt`, `finishedAt`, `robots`, `pages[]` of `{ slug, file, url, fetchedAt, status, bytes, sha256 }`,
  `stop` and `complete`. Seven days are kept.
- **A stop is a stop.** A 403, a challenge page or a `robots.txt` that disallows ends the run, writes `stop.kind: "stop"` in
  the manifest and `/srv/redweek/state/halt.json`; nothing on the VPS asks RedWeek again until a person deletes that file.
  A 429, a timeout or a broken `robots.txt` ends the run with `kind: "backoff"` and waits a day (the next run after that is
  one `robots.txt` probe). While halted, each cron run still writes a manifest saying so, with no request.
- **What the primary does** (`redweek.mjs`, `sweep(..., { source: 'vps' })`; `index.mjs` pulls first): the newest run decides.
  Stop marker `stop`: the primary writes its own `.redweek-stop.json` too (RedWeek's no, via the VPS), card and push as
  for any 403. Marker `backoff`: nothing read, and no direct read either. No run, a failed pull, an unreadable manifest, or
  a run older than **2 hours**: nothing read, the scan says why, and *only then*, and only if this box's own back-off is not
  holding, does it read RedWeek itself, as before. A page whose size or sha256 differs from the manifest is not read; a
  resort with no good page verifies nothing, as for a resort that did not answer.
- **Honest ages.** A week's `seen_at` is its page's own `fetchedAt`, never the time of the pull (the clocks are written after the
  repricing, because `reprice_deal` stamps `now()`). `redweek_checks` gets the same time and `via = 'vps'`
  (`supabase/migrations/20261026_redweek_via.sql`, paste once; until then the watcher says so once an hour and the
  line reads "RedWeek checked at 06:00" without the source). With it, Stays reads **"RedWeek checked at 05:51 (via VPS)"**, and a
  week the watcher posts carries "Read off RedWeek's own page via the VPS at 23/10 05:51 Aruba time" in its note.
- **Taps still read no RedWeek**, from either place.

**Setting it up / what is on the VPS** (all done 22 Oct 2026; the other users there are not this build's to touch):

| where | what |
|---|---|
| VPS user `redweek` | no sudo, locked password, own group; `/srv/redweek/{fetch.mjs,rules.mjs}` are root's (read-only to it); `out/` and `state/` are its own |
| `/home/redweek/.ssh/authorized_keys` (root-owned) | `command="rrsync -ro /srv/redweek/out",restrict,from="100.117.202.92" ssh-ed25519 … primary-root -> redweek@vps` |
| `/etc/ssh/sshd_config.d/70-redweek.conf` | `AllowUsers redweek` (accumulates beside `99-studio.conf` and `60-aruba.conf`, which are untouched) |
| `crontab -u redweek -l` | `50 9,21 * * * flock -n /srv/redweek/state/.lock /usr/bin/node /srv/redweek/fetch.mjs >> /srv/redweek/state/fetch.log 2>&1` |
| primary `/root/.ssh/vps_redweek` (+ `.pub`) | the pull key, 0600, no passphrase (the service runs unattended) |
| primary `/root/.ssh/vps_redweek_known_hosts` | the VPS's ed25519 host key, pinned (`StrictHostKeyChecking=yes`) |

The cron is in **UTC on purpose**: this cron (Ubuntu 22.04, `3.0pl1-137`) has no `CRON_TZ` — the string is not in the binary,
so `CRON_TZ=America/Aruba` would be ignored without a word and the jobs would fire at 01:50 and 13:50 Aruba. Aruba is UTC-4 all
year, so 09:50 and 21:50 UTC *are* 05:50 and 17:50 there. Redeploy after editing `vps/`: `scp vps/fetch.mjs vps/rules.mjs` to the
VPS as root, then `install -o root -g root -m 755 /tmp/fetch.mjs /srv/redweek/` (rules.mjs 644).

By hand: on the VPS `su -s /bin/bash redweek -c 'flock -n /srv/redweek/state/.lock node /srv/redweek/fetch.mjs'` (one run, ~70 s, a real
visit to RedWeek); on the primary `node index.mjs --redweek [--dry]` pulls, reads, judges, posts and re-checks the board and **never
signs in to Interval** (`--once` does, while `WATCH_INTERVAL=on`, even with `--dry`). To undo: delete `WATCH_REDWEEK_SOURCE` from `.env`
and restart; the direct reader is untouched and still stops on a 403 or a timeout as before. To lift a stop that came through
the VPS, delete **both** `.redweek-stop.json` here and `/srv/redweek/state/halt.json` there.

## A member opens a stay

Victor, 22 Oct 2026: *"I want the watch to watch it the moment a member clicks on stays."* This is
the nearest honest version of that — and, since his words of 09:40 and 09:50 the same morning, an
Interval scan on a tap too, inside the guardrails below.

1. **The tap is recorded.** Opening a place in the app calls `record_stay_tap` — a place, a time and the
   **dates the member is looking for** (`from_date`/`to_date`, from the "Looking for" row on Stays,
   remembered on their phone), **no member**, one waiting row per place; a second member's dates *widen* the
   waiting row's rather than being dropped (`supabase/migrations/20261022_stay_taps.sql`, then
   `20261022_tap_window.sql`). The Stays list does the same through `record_board_tap`. The database clamps
   the dates (a start in the past moves to today, a year at most, nonsense is no window) and the watcher
   takes them with the tap (`take_stay_taps`: `window_from`, `window_to`).
2. **Within about thirty seconds** the watcher collects the waiting taps (`take_stay_taps`, robot
   only; it polls every `WATCH_TAP_POLL_SEC`, 30 by default) and, for each place:
   - **RedWeek** — not read. It is read twice a day (above); the journal says when it last was.
   - **Interval, scanned** — only if `WATCH_INTERVAL_SCAN=on` is in `.env` (off until Victor says),
     and only for a place with an Interval code on file (`INTERVAL_ARUBA` in `interval-scan.mjs`: codes
     read off real pages, never guessed). A real browser (Chromium, via the proxy in the locked box)
     reuses the saved session (`.interval-session.json`, 0600), signs in only when there is none that
     works, types the resort's code into the Getaways search ("Resort Name or Code"), **with the member's
     dates in "Earliest/Latest Travel Date"**, and reads the rows with `interval-getaways.mjs`. Interval shows
     at most three rows a resort on a results page, soonest first (the saved 17 Oct page: ten resorts, never
     more than three each, over a six-month search), so a search over two months shows the next three weeks
     and stops. The scan therefore searches again from the last check-in a full page ended on, up to five
     searches, and on the island-wide read follows the page's own "Next Page" (three pages, never into "Areas
     Surrounding"). That is **one scan**: one count against the caps below, one session, one sign-in at most —
     a window of 60 days is not 60 scans. A tap with no dates (an older phone) is scanned for today to 60 days;
     what a scan covered is written down, and a later tap is "served from that scan" only if its dates are
     inside it (otherwise it waits out the 30 minutes and the Grab nudge fires). The resort's own weeks go through `board.mjs` — the same
     floor, ceiling, dedupe and `post_deal` as RedWeek's — with the reference the Grab path writes
     for the same week, `source_url`, and a note saying when it was read. Weeks already on the board
     have their last-seen clock moved; nothing is ever retired by a scan. **Caps:** one scan per resort
     per 30 minutes, ten an hour, three sign-ins in any rolling 24 hours and never two within 30
     minutes — a tap inside the window is served from the last scan. The counters are written before
     the request they limit, in `.interval-scan.json`; if that file cannot be read the scan does not run.
     **Full stop** on a 403, a 429, a captcha, a challenge or lock or "unusual activity" page, a "Please
     wait" page that has not cleared after a few seconds' waiting (it is waited on, never pressed), or
     two refused sign-ins in a row: `.interval-stop.json` is written, the `interval-watcher` card goes
     on the dashboard, ONE push says why (held until 07:00 Aruba at night), and nothing asks Interval
     again — a tap, a restart, or `--once` — until Victor deletes the file. No retry anywhere.
   - **Interval, otherwise** — when the scan is off, stopped, capped, has no code for the place, or
     did not complete, the Grab nudge is exactly what it was: if the Circle's newest Interval week at
     that place is more than 24 hours old, one push to Victor's phone: *"A member is looking at
     <place>. Interval last grabbed <age> ago. Sign in at vip.intervalworld.com and tap Grab."* At
     most once per resort per 12 hours, never between 23:00 and 07:00 Aruba (alertPush's own rule,
     read from alertPush.js), no member or guest named. A place the Circle has never held an
     Interval week at gets no push: nothing says it is on Interval at all. A scan that worked
     replaces the nudge — Interval was just read.
3. **The member sees it.** The stay page prints `RedWeek checked at 06:00` from `redweek_checks`, which the
   watcher writes after every scan. It says when RedWeek was read. It never says anything is available.

Taps and the scheduled scans share one lane, so a tap cannot read the board at the same moment as
a scan and post the same week twice. If the migration has not been applied the watcher says so once
an hour and asks again every ten minutes; nothing else is affected.

The same migration fixes the `42501` the log showed on 22 Oct ("last-seen clocks were NOT moved"):
`grant update (seen_at) on deals`, one column, with a policy that lets a robot through and nobody else.

`taps.test.mjs` holds the RedWeek half and the nudge, `interval-scan.test.mjs` the Interval half —
the caps, the quiet hours, every full stop — with the network made unreachable first, so a test
cannot reach RedWeek, Interval or ntfy.sh. The Interval one drives the real browser session against
a local stand-in for Interval (login, a "Please wait" page, the search form, the real 17 Oct results
page, a challenge, a 403), the real `Circle` and `judgeAndPost` against a stand-in Supabase, and the
real `ntfySend` against a stand-in ntfy. State is in `.taps-state.json`, `.interval-scan.json`,
`.interval-session.json` and `.interval-stop.json` (all git-ignored). Chromium: the box's Playwright
expects `chromium-1228` in root's cache and it lives in openclaw's; `interval-session.mjs` finds it
there (`PLAYWRIGHT_ALT_CACHE` to point elsewhere).

## The Stays list is a tap on the whole board

Victor, 22 Oct 2026: *"The watcher needs to update the moment someone clicks Stays."* Opening the Stays
**list** (not one place) calls `record_board_tap(from, to)` — one waiting row at most, no member — and within
the 30-second poll the watcher re-checks the board. Since later that day that re-check reads **no RedWeek**:
RedWeek is read by the twice-a-day scan, and **every live week on the board is re-checked against what its
source showed then** (`verify.mjs`, `board.mjs verifyBoard`) — by the scan; a tap's pass applies the price
floor and ceiling and the seven-day rule to what the board holds:

| the week is | the board does |
|---|---|
| still listed, same price | its last-seen clock moves |
| still listed, price changed | repriced (`reprice_deal`), with the title that carries the asking price |
| rented on the page | retired: "gone from RedWeek on 22 Oct" |
| not on the page any more | retired the same way — only when the page listed something and the absences are under half the resort's rows; otherwise left, and the 7-day rule has it |
| any watched week at under $40 or over $1,500 a night | retired: "price not credible" |
| not seen for 7 days (RedWeek, Interval, VakayMood) | retired by `retire_stale_deals`: "not seen for 7 days" |

A resort that did not answer teaches nothing. At most one full check per 15 minutes however many lists
are opened (a scan's own check counts), and the sweep keeps its 10 s pacing, its back-off and its stop rules. The
top of Stays prints `RedWeek checked at 06:00 · Board checked N min ago · M weeks retired today` (or `RedWeek
not reachable since 14:20; weeks shown as last seen`) from `redweek_checks`, `board_checks` and
`source_outages`, asks again every
ten seconds for a minute after the tap, and redraws the rows when a newer check appears. Interval, on the
same tap, is the Aruba search for the member's dates inside the scan's box (off unless
`WATCH_INTERVAL_SCAN=on`), with the Grab nudge as fallback. `node index.mjs --once --dry` runs one full pass (RedWeek included, back-off permitting) and prints what a
re-check would do, changing nothing. All of it needs `supabase/migrations/20261022_board_freshness.sql` (after `20261022_stay_taps.sql`);
until it is applied a re-check says what it would do and does none of it.

`node index.mjs --interval-read --confirm` is one read — ONE search, never the several of a scan — of Aruba Getaways on a session somebody else saved
(it never signs in, and says so when there is none). It is a read no member asked for, which the permission
on file does not cover: it refuses without `--confirm`, and `--confirm` is for the day Victor says to, in his
own words.

## What it will and will not post

| find | catalog stay | posts? |
|---|---|---|
| Interval, priced | yes | always — points are Interval's total × points to the dollar × (1 + the Circle's share) |
| Interval, price not read | yes | yes, at the Circle's own rate for those nights; the note says so and Victor confirms before he quotes |
| RedWeek | yes | only when the ask is at least `WATCH_BEAT_BY_PCT` under the resort's **public rate** × nights, the cheapest `WATCH_MAX_PER_RESORT_MONTH` per resort per check-in month; a stay with no public rate on file never posts |
| any | no | never — a deal must belong to a stay. The Interval ones are named in the log: add the place in the Desk and the next pass posts them |

The rules live in `judge.mjs` and are on trial in `judge.test.mjs`. `WATCH_MUST_BEAT_OURS=false`
turns the RedWeek filter off (the cap still applies). Points are read from the Circle's own
settings on every pass — the same two numbers the website prices with — so a week on the board
is the same number as the same week on a live card; if the settings cannot be read, nothing is
posted that pass rather than something fifteen per cent wrong.

Every post carries an expiry of the end of its own check-in day in Aruba, so a week that has
started drops off the board by itself — and a Getaway for tonight stays on it all evening.

Interval is asked twice a pass: the next `WATCH_INTERVAL_SOON_DAYS` days first (14 by
default), then the long window, and the two are merged by listing id. The near window is the
one that matters most — the board leads with what checks in this week — and it is the one a
slow or refused sign-in should not cost.

**VakayMood** — the owner-rental feed the website shows live on Deals — is deliberately not
swept here. It lists the same owner inventory RedWeek does (the same Surf Club studio, the same
week, $166.50 against $166.43), so posting from both would put every week on the board twice.
The Desk can put a VakayMood week on the board by hand from the live card.

It never posts the same week twice. Each find carries a `source_ref` — RedWeek's own posting
id, not the price, so a listing that drops a dollar is still the same week — and that is checked
against **every** deal on the board, not only the live ones. A deal you take down stays down.
The same stay, dates and unit from a *different* source is also treated as the same week, so a
VakayMood week the Desk put up by hand is not doubled by its RedWeek twin.

## The deal scout (23 Oct 2026)

`scout.mjs --collect` (07:15 and 19:15 Aruba), `--digest` (08:00), `--score` (Mondays 06:30). Reads Travelzoo, HolidayPirates,
Secret Flying, Reddit RSS (tips only) and VakayMood's API; judges against the catalog's public rate (great >= 25% under, good >= 15%,
tip = nothing to compare with); great/good go through `post_deal`, tips to #deals as "Deal scout". A 403, 429, challenge or timeout stops that
source for 24 h. Mail is shadow-only (`SCOUT_SHADOW`, default on): `sendMail` refuses any address but Victor's. Port 587 + STARTTLS, because
this server's 465 times out. `20261027_scout_retire.sql` gives scout rows the 7-day retirement; paste it once. Scores for the scholar and
the coach: `premanifest-bot/reports/scout/scores-<week>.json`.
Baseline (fixed 23 Oct): public rate is like for like, per night, `retail x (band rate / rate_high) x room factor` for the cheapest catalog room with the same bedroom count (none: tip), and a deal is great/good only if it is also no dearer than the Circle's own price for that room. `scout.mjs --rejudge` re-checks every scout row on the board and retires the ones that fail ("re-judged: not under the public rate").
Watch e-mail (23 Oct): `scout.mjs --watch-mail` at 08:05 and 20:05. Members with an e-mail-on watch hear about new great/good deals that fit their dates and guests (sleeps must be stated). `SCOUT_MEMBER_MAIL` defaults to `shadow` (everything to Victor only, "[shadow -> Name]", not written to the sent log); only the exact word `live` changes it, on Victor's word. Unsubscribe is `supabase/functions/watch-unsub` (signed token, key `watchmailkey` in the box = `WATCH_MAIL_KEY` secret). Migration `20261028_watch_mail.sql` is applied.

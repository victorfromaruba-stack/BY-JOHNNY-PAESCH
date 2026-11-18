-- A week that costs $10 a night is a data error, not a bargain. Make the database say so.
--
-- WHY. On 17 Oct the board offered a $71 week at a resort that costs ~$3,500. The watcher's judge
-- (watcher/judge.mjs: implausiblyCheap / implausiblyDear) now refuses such rows, but it is only ONE of
-- the writers of `deals`. The Grab path (functions/ingest-deal/index.ts) inserts straight into the table
-- and applies no floor or ceiling at all, and nothing in the database backs either of them up.
-- This puts the same rule where every writer has to pass it.
--
-- THE RULE (same numbers as judge.mjs defaults: minNightly 40, maxPlausibleNightly 1500, in US dollars):
--   an outside week (source redweek / interval / vakaymood, kind 'aruba') may not be INSERTED live, be put
--   back to live (a retired week coming back), or have its points_per_night CHANGED while live, if its
--   nightly dollars fall outside $40..$1,500.
--   Dollars = points_per_night / (points_per_dollar * (1 + service_rate)), read from settings row 1: the
--   source's own price with the Circle's share taken back out, exactly how ingest-deal and the watcher
--   build the points in the first place (verify.mjs rowUsdNightly is the same sum).
--   Not covered on purpose: kind 'trip' rows, and the hand-typed sources (iberostar, hotel, member, airbnb,
--   vrbo, other), whose price scale differs. verify.mjs still looks at a watched row of any kind.
--
-- WHAT IT DOES TO EXISTING DATA: nothing. No row is changed, deleted or revalidated. The trigger fires
-- only on new rows, on a retired week being put back live, and on a change to points_per_night, so a bad
-- row already on the board stays until you look at it, and a seen_at refresh or a retire (status ->
-- 'gone') is never blocked. On 18 Nov 2026 the live board held 31 live rows and none was outside the range
-- (cheapest $296 a night, dearest $656); of all 296 rows it ever held exactly one is outside it, the $8.86
-- Barcelo week of 16 Oct, already retired.
-- Step 2 is the LAST statement, so the SQL editor shows its result: a read-only SELECT of any live outside
-- week already out of range or with no price in points. Expect "No rows returned". If rows come back,
-- retire them by hand:
--   update deals set status='gone', retired_at=now(), retired_reason='implausible price' where id in (...);
--
-- WHAT IT DOES TO WRITERS: a bad insert now raises 'deals_price_implausible' (SQLSTATE 23514). ingest-deal
-- reports an insert error as state 'failed' with that message, so the Grab panel shows it; post_deal and
-- reprice_deal raise instead of storing it (the watcher logs "could not post ..." and carries on).
-- Two corners of ingest-deal stay quiet and want a fix the next time it is deployed: a retired week with an
-- implausible price that a Grab sees again is not put back (the database refuses) but ingest-deal ignores
-- that update's error and still says "Back on"; and a confirmation e-mail with an implausible price comes
-- back as an HTTP 500 that the Gmail forwarder retries every five minutes without a label.
--
-- UNDO: drop trigger deals_price_sane on deals; drop function deals_price_sane();
-- Safe to run twice. Paste the whole file into the SQL editor.
-- CHECKED 18 Nov 2026 in a scratch Postgres (PGlite, Postgres 17) with the real deals and settings
-- definitions and the real post_deal / reprice_deal / retire_* bodies from schema.sql: it applies twice,
-- changes no row, refuses the 17 Oct $71 week, agrees with judge.mjs on 9,308 prices including every cent
-- around both limits, and refuses exactly one of the 296 rows the board ever held. NOT yet run on the
-- live project: that is the paste.

-- ---------- 1. The guard ----------
create or replace function deals_price_sane()
returns trigger language plpgsql set search_path = public as $$
declare
  ppd numeric; svc numeric; usd numeric;
  lo constant numeric := 40;     -- keep equal to judge.mjs implausiblyCheap default
  hi constant numeric := 1500;   -- keep equal to judge.mjs implausiblyDear default
begin
  if new.status is distinct from 'live' or new.kind is distinct from 'aruba'
     or new.source::text not in ('redweek', 'interval', 'vakaymood') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.points_per_night is not distinct from old.points_per_night
     and old.status is not distinct from 'live' then
    return new;                                  -- not a price change: leave seen_at refreshes alone
  end if;
  select coalesce(nullif(points_per_dollar, 0), 100), coalesce(service_rate, 0) into ppd, svc
    from settings where id = 1;
  ppd := coalesce(ppd, 100); svc := coalesce(svc, 0);
  if new.points_per_night is null or new.points_per_night <= 0 then
    raise exception 'deals_price_implausible: no price in points' using errcode = '23514';
  end if;
  usd := new.points_per_night / (ppd * (1 + svc));
  if usd < lo or usd > hi then
    raise exception 'deals_price_implausible: % a night all-in is outside $%..$% — a broken listing, not a deal',
      round(usd, 2), lo, hi using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists deals_price_sane on deals;
create trigger deals_price_sane before insert or update on deals
  for each row execute function deals_price_sane();

-- ---------- 2. Look after (read-only; the editor shows this one): live outside weeks out of range ----------
select d.id, d.title, d.source, d.from_date, d.nights, d.points_per_night,
       round(d.points_per_night / (coalesce(nullif(s.points_per_dollar, 0), 100) * (1 + coalesce(s.service_rate, 0))), 2) as nightly_usd
  from deals d
  left join settings s on s.id = 1
 where d.status = 'live' and d.kind = 'aruba' and d.source::text in ('redweek', 'interval', 'vakaymood')
   and (d.points_per_night is null
        or d.points_per_night / (coalesce(nullif(s.points_per_dollar, 0), 100) * (1 + coalesce(s.service_rate, 0))) not between 40 and 1500)
 order by nightly_usd;

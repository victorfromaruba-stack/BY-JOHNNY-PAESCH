-- A week that costs $10 a night is a data error, not a bargain. Make the database say so.
--
-- WHY. On 17 Oct the board offered a $71 week at a resort that costs ~$3,500. The watcher's judge
-- (watcher/judge.mjs: implausiblyCheap / implausiblyDear) now refuses such rows, but it is only ONE of
-- the writers of `deals`. The Grab path (functions/ingest-deal/index.ts) inserts straight into the table
-- and applies no floor or ceiling at all, and nothing in the database backs either of them up.
-- This puts the same rule where every writer has to pass it.
--
-- THE RULE (same numbers as judge.mjs defaults: minNightly 40, maxPlausibleNightly 1500, in US dollars):
--   an outside week (source redweek / interval / vakaymood, kind 'aruba') may not be INSERTED live, or
--   have its points_per_night CHANGED while live, if its all-in nightly dollars fall outside $40..$1,500.
--   Dollars = points_per_night / (points_per_dollar * (1 + service_rate)), read from settings row 1 —
--   exactly how ingest-deal builds the points in the first place.
--
-- WHAT IT DOES TO EXISTING DATA: nothing. No row is changed, deleted or revalidated. The trigger fires
-- only on new rows and on a change to points_per_night, so a bad row already on the board stays
-- until you look at it — and a seen_at refresh or a retire (status -> 'gone') is never blocked.
-- Step 1 below is a read-only SELECT that lists any live rows already outside the range: run it first.
-- If rows come back, retire them by hand (update deals set status='gone', retired_reason='implausible price' where id in (...)).
--
-- WHAT IT DOES TO WRITERS: a bad insert now raises 'deals_price_implausible' (SQLSTATE 23514). ingest-deal
-- already reports an insert error as state 'failed' with the message, so the Grab panel shows it; the
-- watcher's post_deal / reprice_deal will raise instead of storing it.
--
-- UNDO: drop trigger deals_price_sane on deals; drop function deals_price_sane();
-- Safe to run twice. Paste the whole block into the SQL editor.
-- NOT RUN: written on a machine with no Postgres server; read it once before you paste.

-- ---------- 1. Look first (read-only): live outside weeks already out of range ----------
select d.id, d.title, d.source, d.from_date, d.nights, d.points_per_night,
       round(d.points_per_night / (coalesce(nullif(s.points_per_dollar, 0), 100) * (1 + coalesce(s.service_rate, 0))), 2) as nightly_usd
  from deals d
  left join settings s on s.id = 1
 where d.status = 'live' and d.kind = 'aruba' and d.source::text in ('redweek', 'interval', 'vakaymood')
   and d.points_per_night / (coalesce(nullif(s.points_per_dollar, 0), 100) * (1 + coalesce(s.service_rate, 0))) not between 40 and 1500
 order by nightly_usd;

-- ---------- 2. The guard ----------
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

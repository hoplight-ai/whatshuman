-- What's Human: the leaderboard (Whit, 2026-12-27: "make the what's human leaderboard.")
--
-- One new table and two new functions. Nothing that exists is changed or dropped.
--
-- No accounts: a player is the session their browser already has, plus a name they pick. Scores are
-- counted here from the guesses already saved, whose right or wrong the database sets itself
-- (votes_set_was_correct), so a browser cannot send a score.
--
-- The session id is the only thing that proves a row is yours, so it never leaves the database: the
-- table is closed to the public key, and the board function returns names and numbers alone.
--
-- To take a name off the board: update public.whatshuman_players set hidden = true where lower(name) = '...';
--
-- Undo: drop function public.whatshuman_join(uuid, text); drop function public.whatshuman_board(uuid);
--       drop table public.whatshuman_players;

create table if not exists public.whatshuman_players (
  session_id uuid primary key references public.sessions (id) on delete cascade,
  name       text not null check (name ~ '^[A-Za-z0-9_]{2,20}$'),
  hidden     boolean not null default false,
  joined_at  timestamptz not null default now()
);
create unique index if not exists whatshuman_players_name on public.whatshuman_players (lower(name));
alter table public.whatshuman_players enable row level security;
revoke all on table public.whatshuman_players from public, anon, authenticated;

-- The board: the top ten, and the caller's row wherever it falls. A round is ten guesses, and ten is
-- what it takes to be listed. The order is accuracy pulled toward a coin flip by ten guesses, so a
-- lucky first round does not sit above someone who has kept it up.
create or replace function public.whatshuman_board(p_session uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with guesses as (
    select v.session_id, v.was_correct,
           row_number() over (partition by v.session_id order by v.voted_at, v.id)
             - row_number() over (partition by v.session_id, v.was_correct order by v.voted_at, v.id) as run
    from public.votes v
    join public.whatshuman_players p on p.session_id = v.session_id and not p.hidden
  ),
  streaks as (
    select session_id, max(len) as best
    from (select session_id, run, count(*) as len from guesses where was_correct group by session_id, run) r
    group by session_id
  ),
  totals as (
    select session_id, count(*) as played, count(*) filter (where was_correct) as correct
    from guesses group by session_id having count(*) >= 10
  ),
  ranked as (
    select t.session_id, p.name, t.played, coalesce(s.best, 0) as best,
           round(100.0 * t.correct / t.played)::int as accuracy,
           row_number() over (
             order by (t.correct + 5.0) / (t.played + 10.0) desc, t.played desc, p.joined_at, p.session_id
           ) as rank
    from totals t
    join public.whatshuman_players p on p.session_id = t.session_id
    left join streaks s on s.session_id = t.session_id
  ),
  listed as (
    select rank, session_id = p_session as me,
           jsonb_build_object('rank', rank, 'name', name, 'accuracy', accuracy, 'played', played,
                              'streak', best, 'me', coalesce(session_id = p_session, false)) as line
    from ranked
  )
  select jsonb_build_object(
    'qualify', 10,
    'players', (select count(*) from ranked),
    'played', (select count(*) from public.votes where session_id = p_session),
    'top', coalesce((select jsonb_agg(line order by rank) from listed where rank <= 10), '[]'::jsonb),
    'me', (select line from listed where me)
  );
$$;

-- Take a name, or change it. Answers {"ok": true} or {"ok": false, "why": "shape|blocked|plays|taken"}.
create or replace function public.whatshuman_join(p_session uuid, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name  text := btrim(coalesce(p_name, ''));
  -- Read the way a person would: case, underscores and number-for-letter swaps set aside.
  v_plain text := translate(replace(lower(v_name), '_', ''), '013457', 'oieast');
begin
  if v_name !~ '^[A-Za-z0-9_]{2,20}$' then
    return jsonb_build_object('ok', false, 'why', 'shape');
  end if;
  if v_plain ~ '(nigg|fagg|kike|spick|chink|gook|trann|retard|hitler|nazi|kkk|cunt|fuck|shit|bitch|whore|slut|penis|vagina|porn)'
     or v_plain in ('admin', 'administrator', 'moderator', 'mod', 'hoplight', 'fag', 'dyke', 'coon', 'wetback', 'rape', 'rapist', 'dick', 'cock') then
    return jsonb_build_object('ok', false, 'why', 'blocked');
  end if;
  if (select count(*) from public.votes where session_id = p_session) < 10 then
    return jsonb_build_object('ok', false, 'why', 'plays');
  end if;
  insert into public.whatshuman_players as w (session_id, name) values (p_session, v_name)
  on conflict (session_id) do update set name = excluded.name;
  return jsonb_build_object('ok', true);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'why', 'taken');
end;
$$;

revoke all on function public.whatshuman_board(uuid) from public;
revoke all on function public.whatshuman_join(uuid, text) from public;
grant execute on function public.whatshuman_board(uuid) to anon, authenticated;
grant execute on function public.whatshuman_join(uuid, text) to anon, authenticated;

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

begin;
-- Pointing at sessions takes a brief lock on it. If the game is busy this gives up and changes nothing.
set local lock_timeout = '3s';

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
  with totals as (
    select v.session_id, count(*) as played, count(*) filter (where v.was_correct) as correct
    from public.votes v
    join public.whatshuman_players p on p.session_id = v.session_id and not p.hidden
    group by v.session_id having count(*) >= 10
  ),
  ranked as (
    select t.session_id, p.name, t.played, round(100.0 * t.correct / t.played)::int as accuracy,
           row_number() over (
             order by (t.correct + 5.0) / (t.played + 10.0) desc, t.played desc, p.joined_at, p.session_id
           ) as rank
    from totals t
    join public.whatshuman_players p on p.session_id = t.session_id
  ),
  -- Only the rows that are shown have their guesses read in order, for the longest run of right ones.
  shown as (
    select r.*, coalesce(r.session_id = p_session, false) as me,
           coalesce((
             select max(len) from (
               select count(*) as len
               from (
                 select v.was_correct,
                        row_number() over (order by v.voted_at, v.id)
                          - row_number() over (partition by v.was_correct order by v.voted_at, v.id) as run
                 from public.votes v where v.session_id = r.session_id
               ) g
               where g.was_correct group by g.run
             ) runs
           ), 0) as streak
    from ranked r
    where r.rank <= 10 or r.session_id = p_session
  ),
  lines as (
    select rank, me, jsonb_build_object('rank', rank, 'name', name, 'accuracy', accuracy, 'played', played,
                                        'streak', streak, 'me', me) as line
    from shown
  )
  select jsonb_build_object(
    'qualify', 10,
    'players', (select count(*) from ranked),
    'played', (select count(*) from public.votes where session_id = p_session),
    'top', coalesce((select jsonb_agg(line order by rank) from lines where rank <= 10), '[]'::jsonb),
    'me', (select line from lines where me)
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
  -- Number-for-letter swaps set aside, then read two ways: word by word, and with underscores gone.
  v_plain text := translate(lower(v_name), '013457', 'oieast');
  v_flat  text := replace(v_plain, '_', '');
  -- The whole name with any number on the end dropped: nazi88, admin1.
  v_whole text := translate(replace(regexp_replace(lower(v_name), '[0-9_]+$', ''), '_', ''), '013457', 'oieast');
  v_words text[] := string_to_array(v_plain, '_') || regexp_split_to_array(lower(v_name), '[^a-z]+') || v_flat || v_whole;
begin
  if v_name !~ '^[A-Za-z0-9_]{2,20}$' then
    return jsonb_build_object('ok', false, 'why', 'shape');
  end if;
  -- Anywhere: strings no ordinary name holds. Whole words only: the ones that sit inside real names
  -- (Nazir, Matsushita, Pornchai, Tran_Nguyen, who_reads).
  if v_flat ~ '(nigg|fagg|retard|hitler|kkk|cunt|fuck|bitch|tranny|wetback|childporn)'
     or v_words && array[
       'fag', 'fags', 'dyke', 'dykes', 'coon', 'coons', 'spic', 'spics', 'spick', 'spicks', 'chink', 'chinks',
       'gook', 'gooks', 'kike', 'kikes', 'negro', 'negros', 'nazi', 'nazis', 'whore', 'whores', 'slut', 'sluts',
       'rape', 'raped', 'rapist', 'shit', 'shits', 'shithead', 'porn', 'porno', 'penis', 'vagina',
       'admin', 'administrator', 'moderator', 'hoplight']
     or v_whole in ('dick', 'cock', 'mod') then -- alone only: Moby_Dick and Philip_K_Dick are welcome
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

commit;

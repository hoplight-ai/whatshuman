-- What's Human?: narrow the table permissions to what the game uses.
--
-- NOT APPLIED. Written in the 2026-12-24 review for the owner to apply.
--
-- Order matters:
--   1. Deploy the app version that ships with this file first. The version before it saves a session
--      in a way these permissions refuse, and the game would not start.
--   2. If 20260612_human_or_ai_schema.sql is going to be applied, apply it BEFORE this file: it sets
--      wider permissions of its own. This file covers its tables when they exist and skips them when
--      they do not.
--
-- Safe to run more than once. Changes no existing row.

begin;

-- 1. Start clean: every policy on the game's tables goes, whatever it was named, and so does every
--    browser-side privilege. Policies add up, so one left behind would undo the rest.
do $$
declare
  t text;
  p record;
begin
  foreach t in array array['phrases', 'sessions', 'votes', 'vote_explanations', 'user_profiles'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- 2. phrases: read approved rows, and only the columns the game asks for (CLAUDE.md corpus rule 4).
create policy phrases_read_approved on public.phrases
  for select to anon, authenticated using (approved = true);
grant select (id, text, word_count, source_type, register, human_source, human_source_url, human_era,
              ai_prompt_id, tell_density, tells_present, approved)
  on public.phrases to anon, authenticated;

-- 3. sessions: create only.
create policy sessions_create on public.sessions
  for insert to anon, authenticated with check (true);
grant insert (id, age_bucket, primary_register) on public.sessions to anon, authenticated;

-- 4. votes: cast one, and read the columns behind the community split.
create policy votes_cast on public.votes
  for insert to anon, authenticated with check (true);
create policy votes_read on public.votes
  for select to anon, authenticated using (true);
grant insert (session_id, phrase_id, vote, was_correct) on public.votes to anon, authenticated;
grant select (id, phrase_id, vote, was_correct) on public.votes to anon, authenticated;

-- The database works out whether a vote was right.
create or replace function public.votes_set_was_correct() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  answer text;
begin
  select p.source_type into answer from public.phrases p where p.id = new.phrase_id and p.approved;
  if answer is null then
    raise exception 'phrase is not in play' using errcode = '23514';
  end if;
  new.was_correct := (new.vote = answer);
  return new;
end $$;
revoke all on function public.votes_set_was_correct() from public, anon, authenticated;
drop trigger if exists votes_set_was_correct on public.votes;
create trigger votes_set_was_correct before insert on public.votes
  for each row execute function public.votes_set_was_correct();

-- The game saves one row at a time; so do browsers. Server-side jobs are not limited.
create or replace function public.one_row_per_request() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') and (select count(*) from new_rows) > 1 then
    raise exception 'one row per request' using errcode = '23514';
  end if;
  return null;
end $$;
drop trigger if exists sessions_one_row on public.sessions;
create trigger sessions_one_row after insert on public.sessions
  referencing new table as new_rows for each statement execute function public.one_row_per_request();
drop trigger if exists votes_one_row on public.votes;
create trigger votes_one_row after insert on public.votes
  referencing new table as new_rows for each statement execute function public.one_row_per_request();

-- 5. The tables from 20260612, when they exist.
do $$
begin
  if to_regclass('public.vote_explanations') is not null then
    alter table public.vote_explanations drop constraint if exists vote_explanations_size;
    alter table public.vote_explanations add constraint vote_explanations_size
      check (coalesce(length(qualitative_text), 0) <= 500 and cardinality(clicked_word_indices) <= 60);
    create unique index if not exists vote_explanations_one_per_vote on public.vote_explanations (vote_id);
    create policy vote_explanations_add on public.vote_explanations
      for insert to anon, authenticated with check (true);
    create policy vote_explanations_read on public.vote_explanations
      for select to anon, authenticated using (true);
    grant insert (vote_id, clicked_word_indices, qualitative_text) on public.vote_explanations to anon, authenticated;
    -- The words players tapped are shown to others; what they typed is not.
    grant select (vote_id, clicked_word_indices) on public.vote_explanations to anon, authenticated;
    drop trigger if exists vote_explanations_one_row on public.vote_explanations;
    create trigger vote_explanations_one_row after insert on public.vote_explanations
      referencing new table as new_rows for each statement execute function public.one_row_per_request();
  end if;

  if to_regclass('public.user_profiles') is not null then
    alter table public.user_profiles drop constraint if exists user_profiles_sane;
    alter table public.user_profiles add constraint user_profiles_sane check (
      username ~ '^[A-Za-z0-9_]{2,20}$'
      and total_correct between 0 and total_played
      and best_streak between 0 and total_correct
    );
    -- Signed out: only enough to check whether a name is taken. Signed in: your own row.
    create policy user_profiles_name_check on public.user_profiles for select to anon using (true);
    create policy user_profiles_read_own on public.user_profiles
      for select to authenticated using (auth.uid() = user_id);
    create policy user_profiles_create_own on public.user_profiles
      for insert to authenticated with check (auth.uid() = user_id);
    create policy user_profiles_update_own on public.user_profiles
      for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
    grant select (user_id, username) on public.user_profiles to anon;
    grant select on public.user_profiles to authenticated;
    grant insert (user_id, username, marketing_opt_in) on public.user_profiles to authenticated;
    grant update (total_correct, total_played, best_streak) on public.user_profiles to authenticated;
  end if;
end $$;

commit;

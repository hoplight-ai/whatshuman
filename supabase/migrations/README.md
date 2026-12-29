# Which of these files is on the live database

The live database is shared with Rayli (`xrjvyagopnjlqfqvwlbg`). A change to it lands through the Rayli
repo's migration run, on Whit's typed yes, never from this repo.

## 20261227_leaderboard.sql: APPLIED 2026-12-27

Applied as Rayli's `0322_whats_human_gets_a_leaderboard.sql` (run 52163957549) after Whit typed "SHIP IT".
To hide a rude name, set `hidden = true` on its row in `public.whatshuman_players`.

When a player asks to be removed, the privacy page (`src/routes/privacy.tsx`) promises deletion, not hiding:
delete the row for that name in `public.whatshuman_players`, and when they ask for their guesses too, delete its
row in `public.sessions`: its guesses and its name go with it (both links delete on cascade, read from the live
database's structure 2026-12-28). Deleting only the name leaves the guesses. Whit's yes each time.

## 20261224_table_permissions.sql: APPLIED 2026-12-24

In the live ledger as `whatshuman_table_permissions` (20261224071513).

## 20260612_human_or_ai_schema.sql: NOT APPLIED as written

Counted 2026-12-27: the live database has none of its `vote_explanations`, `user_profiles` or
`leaderboard`. The leaderboard above replaces the last two. Without `vote_explanations`, the words a
player taps to say what gave a phrase away are not saved.

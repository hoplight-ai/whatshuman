// The leaderboard's database file, run on a throwaway Postgres. Nothing here reaches a real
// database. Needs Postgres's programs on this machine:  node --test scripts/board-sql.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MIGRATION = new URL("../supabase/migrations/20261227_leaderboard.sql", import.meta.url);

const linux = "/usr/lib/postgresql";
const places = [
  ...(process.env.PATH ?? "").split(":"),
  ...(existsSync(linux) ? readdirSync(linux).map((v) => join(linux, v, "bin")) : []),
];
const bin = places.find((p) => existsSync(join(p, "initdb")) && existsSync(join(p, "postgres")));
const run = (cmd, args, input) =>
  execFileSync(join(bin, cmd), args, {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, LC_ALL: "C" }, // Postgres on a Mac will not start with no language set
  });

let dir;
const psql = (sql, role) =>
  run(
    "psql",
    ["-h", dir, "-U", "postgres", "-d", "postgres", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-f", "-"],
    `${role ? `set role ${role};\n` : ""}${sql}`,
  ).trim();
const refused = (sql) => {
  try {
    psql(sql, "anon");
  } catch (e) {
    return String(e.stderr);
  }
  return "";
};

const sid = (n) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** A player's guesses in order: "1" right, "0" wrong. */
const play = (n, results) =>
  psql(`insert into public.sessions (id) values ('${sid(n)}') on conflict do nothing;
    insert into public.votes (session_id, phrase_id, was_correct, voted_at)
    select '${sid(n)}', gen_random_uuid(), r = '1', timestamptz '2026-12-01' + i * interval '1 minute'
    from regexp_split_to_table('${results}', '') with ordinality t(r, i);`);
const call = (sql) => JSON.parse(psql(`select ${sql};`, "anon"));
const joinAs = (n, name) => call(`public.whatshuman_join('${sid(n)}', '${name}')`);
const board = (n) => call(`public.whatshuman_board(${n ? `'${sid(n)}'` : ""})`);

before(() => {
  assert.ok(bin, "Postgres's programs were not found on this machine");
  dir = mkdtempSync(join(tmpdir(), "whb-"));
  run("initdb", ["-D", join(dir, "data"), "-U", "postgres", "-A", "trust", "--no-sync"]);
  run("pg_ctl", ["-D", join(dir, "data"), "-w", "-l", join(dir, "log"), "-o", `-k ${dir} -c listen_addresses=''`, "start"]);
  // The two live tables, as far as the leaderboard reads them.
  psql(`create role anon nologin; create role authenticated nologin;
    create table public.sessions (id uuid primary key default gen_random_uuid());
    create table public.votes (
      id uuid primary key default gen_random_uuid(),
      session_id uuid not null references public.sessions (id) on delete cascade,
      phrase_id uuid not null, was_correct boolean not null, voted_at timestamptz not null default now());
    alter table public.votes enable row level security;`);
  const sql = readFileSync(MIGRATION, "utf8");
  psql(sql);
  psql(sql); // running it twice changes nothing
});
after(() => {
  if (!dir) return;
  try {
    run("pg_ctl", ["-D", join(dir, "data"), "-m", "immediate", "stop"]);
  } catch {
    /* it never started */
  }
  rmSync(dir, { recursive: true, force: true });
});

test("an empty board answers, with ten guesses to qualify", () => {
  assert.deepEqual(board(), { qualify: 10, players: 0, played: 0, top: [], me: null });
});

test("a name needs a finished round, and shows real saved scores", () => {
  play(1, "110111011"); // nine guesses
  assert.deepEqual(joinAs(1, "early_bird"), { ok: false, why: "plays" });
  play(1, "1");
  assert.deepEqual(joinAs(1, "early_bird"), { ok: true });
  const line = { rank: 1, name: "early_bird", accuracy: 80, played: 10, streak: 3, me: true };
  assert.deepEqual(board(1), { qualify: 10, players: 1, played: 10, top: [line], me: line });
  assert.equal(board().top[0].me, false, "a stranger is not told the row is theirs");
  assert.equal(board().me, null);
});

test("someone who has kept it up ranks above a lucky first round", () => {
  play(2, "1".repeat(9) + "0"); // 90% of 10
  play(3, ("1".repeat(17) + "000").repeat(5)); // 85% of 100
  joinAs(2, "lucky_start");
  joinAs(3, "steady_hand");
  const names = board().top.map((r) => r.name);
  assert.ok(names.indexOf("steady_hand") < names.indexOf("lucky_start"), names.join());
  assert.equal(board(3).me.streak, 17);
});

test("two people cannot hold one name, whatever the capitals; a player can change theirs", () => {
  assert.deepEqual(joinAs(2, "Steady_Hand"), { ok: false, why: "taken" });
  assert.deepEqual(joinAs(2, "second_wind"), { ok: true });
  assert.equal(board(2).me.name, "second_wind");
  assert.equal(board().players, 3);
});

test("names that are not names, or are slurs in disguise, are refused", () => {
  for (const n of ["", "a", "a b", "x".repeat(21), "<b>hi</b>", "drop;"])
    assert.equal(joinAs(1, n).why, "shape", n);
  const slurs = ["n1gg3r", "N_i_g_g_a", "h1tler", "s_h_1_t", "SPIC", "fags", "c00ns", "big_nazi", "nazi88", "chink22", "whore69"];
  for (const n of [...slurs, "Admin", "admin1", "hoplight_admin", "dick", "mod_2"])
    assert.equal(joinAs(1, n).why, "blocked", n);
  // Real names, and things a reader might pick, that hold a bad word by accident.
  const fine = ["Dickens_fan", "Hancock", "raccoon", "grape_soda", "therapist", "who_reads"];
  const names = ["Nazir", "Nazia", "Tran_Nguyen", "Yoshito", "Matsushita", "Siriporn", "Kikelomo"];
  for (const n of [...fine, ...names, "who_really_knows", "mango_ok", "Moby_Dick", "Philip_K_Dick", "modern_7"])
    assert.equal(joinAs(1, n).ok, true, n);
  joinAs(1, "early_bird");
});

test("a player past tenth place still gets their row", () => {
  for (let n = 20; n < 32; n += 1) {
    play(n, "1".repeat(30));
    joinAs(n, `ace_${n}`);
  }
  const mine = board(1);
  assert.equal(mine.top.length, 10);
  assert.ok(mine.top.every((r) => !r.me));
  assert.ok(mine.me.rank > 10 && mine.me.me);
});

test("a hidden name leaves the board and cannot come back by renaming", () => {
  psql("update public.whatshuman_players set hidden = true where name = 'ace_20';");
  assert.equal(joinAs(20, "ace_back").ok, true);
  assert.ok(!JSON.stringify(board(20)).includes("ace_back"));
  assert.equal(board(20).me, null);
});

test("the public key cannot read or write the table, and no session id ever comes out", () => {
  assert.match(refused("select * from public.whatshuman_players;"), /permission denied/);
  assert.match(
    refused(`insert into public.whatshuman_players (session_id, name) values ('${sid(1)}', 'sneak');`),
    /permission denied/,
  );
  assert.ok(!/d0000000-/.test(JSON.stringify([board(1), joinAs(1, "early_bird")])));
});

test("a session nobody has seen cannot join", () => {
  assert.deepEqual(joinAs(999, "nobody"), { ok: false, why: "plays" });
});

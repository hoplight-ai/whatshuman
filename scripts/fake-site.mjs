// Test helper: the built site on a local port, and a stand-in for the database that applies the
// same limits the real one does (1,000 rows a reply, the allowed values, one vote per phrase per
// session). Nothing here reaches a real database.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, extname, join, normalize } from "node:path";

const client = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "client");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
};

export async function startSite() {
  const server = createServer((req, res) => {
    let file = join(client, normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)));
    if (!file.startsWith(client) || !existsSync(file) || statSync(file).isDirectory())
      file = join(client, "_shell.html");
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((r) => server.close(r)),
  };
}

const uuid = (side, n) => `${side}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AGES = [null, "under_25", "25_to_40", "40_to_60", "60_plus"];

export function makePhrases({ humans = 1013, ais = 385 } = {}) {
  const make = (source_type, count, side) =>
    Array.from({ length: count }, (_, i) => ({
      id: uuid(side, i),
      text: `Plain ${source_type} words number ${i} here`,
      word_count: 6,
      source_type,
      register: "casual",
      human_source: null,
      human_source_url: null,
      human_era: null,
      ai_prompt_id: null,
      tell_density: 1,
      tells_present: source_type === "ai" ? ["T58"] : [],
      approved: true,
    }));
  return [...make("human", humans, "a"), ...make("ai", ais, "b")];
}

/** Answers every database call on the context. `hooks.before(url, request)` may delay or take over a reply. */
export async function fakeDatabase(
  context,
  { phrases = makePhrases(), hooks = {}, ...canned } = {},
) {
  const db = { phrases, sessions: new Map(), votes: [], explanations: [], requests: [], ...canned };
  await context.route(
    (u) => u.hostname !== "127.0.0.1",
    async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const cors = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "*",
        "access-control-expose-headers": "*",
      };
      const reply = (status, body, headers = {}) =>
        route
          .fulfill({
            status,
            headers: { ...cors, ...headers },
            contentType: "application/json",
            body: body === null ? "" : JSON.stringify(body),
          })
          .catch(() => {});
      if (!url.pathname.startsWith("/rest/v1/")) {
        const kind = req.resourceType();
        return route.fulfill({
          status: 200,
          headers: cors,
          contentType: kind === "stylesheet" ? "text/css" : "text/javascript",
          body: "",
        });
      }
      if (req.method() === "OPTIONS") return reply(200, null);
      const table = url.pathname.slice("/rest/v1/".length);
      db.requests.push({ method: req.method(), table, url: req.url() });
      if (await hooks.before?.(url, req, route)) return;
      // Longer addresses than this are refused by common gateways.
      if (req.url().length > 8000) return reply(414, { message: "URI too long" });

      const q = url.searchParams;
      const body = ["POST", "PATCH"].includes(req.method()) ? req.postDataJSON() : null;
      if (table === "phrases") {
        let rows = db.phrases.filter((p) => p.approved);
        if (q.get("source_type"))
          rows = rows.filter((p) => `eq.${p.source_type}` === q.get("source_type"));
        for (const f of q.getAll("id")) {
          const ids = new Set(
            f
              .replace(/^not\./, "")
              .replace(/^in\.\(|\)$/g, "")
              .split(","),
          );
          rows = rows.filter((p) => ids.has(p.id) !== f.startsWith("not."));
        }
        const total = rows.length;
        const from = Number(q.get("offset") ?? 0);
        rows = rows.slice(from, from + Math.min(Number(q.get("limit") ?? 1000), 1000));
        const cols = (q.get("select") ?? "*").split(",").map((c) => c.trim());
        return reply(
          200,
          cols[0] === "*" ? rows : rows.map((p) => Object.fromEntries(cols.map((c) => [c, p[c]]))),
          {
            "content-range": `${rows.length ? `${from}-${from + rows.length - 1}` : "*"}/${total}`,
          },
        );
      }
      if (table === "sessions" && req.method() === "POST") {
        if (!AGES.includes(body.age_bucket ?? null))
          return reply(400, { code: "23514", message: "violates check constraint" });
        const upsert = (req.headers().prefer ?? "").includes("merge-duplicates");
        if (db.sessions.has(body.id) && !upsert)
          return reply(409, { code: "23505", message: "duplicate key" });
        db.sessions.set(body.id, { ...db.sessions.get(body.id), ...body });
        return reply(201, null);
      }
      if (table === "votes" && req.method() === "POST") {
        if (
          db.votes.some((v) => v.session_id === body.session_id && v.phrase_id === body.phrase_id)
        )
          return reply(409, { code: "23505", message: "duplicate key" });
        const row = { ...body, id: uuid("c", db.votes.length) };
        db.votes.push(row);
        return reply(201, { id: row.id });
      }
      if (table === "votes")
        return reply(200, req.method() === "HEAD" ? null : (db.pastVotes ?? []), {
          "content-range": "*/0",
        });
      if (table === "vote_explanations" && req.method() === "POST") {
        db.explanations.push(body);
        return reply(201, null);
      }
      if (table === "vote_explanations") return reply(200, db.pastExplanations ?? []);
      // The leaderboard's two functions, as supabase/migrations/20261227_leaderboard.sql answers them.
      if (table === "rpc/whatshuman_board") {
        const played = db.votes.filter((v) => v.session_id === body.p_session).length;
        const board = db.board ?? { qualify: 10, players: 0, top: [], me: null };
        return reply(200, { played, ...board });
      }
      if (table === "rpc/whatshuman_join") {
        const name = body.p_name;
        const no = (why) => reply(200, { ok: false, why });
        if (!/^[A-Za-z0-9_]{2,20}$/.test(name)) return no("shape");
        if ((db.takenNames ?? []).includes(name.toLowerCase())) return no("taken");
        const mine = db.votes.filter((v) => v.session_id === body.p_session);
        if (mine.length < 10) return no("plays");
        const line = { rank: 1, name, accuracy: 60, played: mine.length, streak: 4, me: true };
        db.board = { qualify: 10, players: 1, top: [line], me: line };
        return reply(200, { ok: true });
      }
      return reply(200, []);
    },
  );
  return db;
}

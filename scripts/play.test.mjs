// The game played in a real browser against a stand-in database. Each test holds one bug fixed in
// the 2026-12-24 review. Run after `npm run build`:  node --test scripts/play.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { fakeDatabase, makePhrases, startSite } from "./fake-site.mjs";

let site;
let browser;
before(async () => {
  site = await startSite();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await site?.close();
});

const PHONE = { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true };

async function open({ onboarded = true, path = "/", init, context: options = PHONE, ...db } = {}) {
  const context = await browser.newContext(options);
  if (onboarded)
    await context.addInitScript(() => window.localStorage.setItem("hoai_onboarded", "1"));
  if (init) await context.addInitScript(init);
  const data = await fakeDatabase(context, db);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(site.base + path);
  return { context, page, data };
}

const button = (page, name) => page.getByRole("button", { name, exact: true });

const READ = 400; // a new card ignores taps for a moment, so give it one

async function guess(page, name) {
  await button(page, name).waitFor();
  await page.waitForTimeout(READ);
  await button(page, name).click();
}

// Plays the round on screen, right on every phrase unless told otherwise. Returns the phrases shown.
async function playRound(page, { wrong = false } = {}) {
  const shown = [];
  await button(page, "Human").waitFor();
  const total = Number((await page.getByText(/^\d+ \/ \d+$/).innerText()).split("/")[1]);
  for (let i = 1; i <= total; i++) {
    await page.getByText(`${i} / ${total}`, { exact: true }).waitFor();
    const text = await page.locator("p.font-serif").first().innerText();
    shown.push(text.replace(/[“”]/g, ""));
    const isHuman = text.includes("human");
    await guess(page, isHuman !== wrong ? "Human" : "AI");
    await page
      .locator("button:enabled", {
        hasText: /^(Skip|Got it|Got it — see results|Next phrase|See results)$/,
      })
      .click();
  }
  await page.getByText("Round complete").waitFor();
  return shown;
}

test("rounds draw from the whole library, not the first rows of the table", async () => {
  const seen = new Set();
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      const { context, page } = await open();
      for (const t of await playRound(page)) seen.add(t);
      await context.close();
    }),
  );
  const beyond = [...seen].filter((t) => Number(t.match(/\d+/)[0]) >= 60);
  // 40 draws over 1,398 phrases: all of them landing in the first 60 rows a side is one in 10^30.
  assert.ok(
    beyond.length >= 10,
    `only ${beyond.length} of ${seen.size} phrases came from past row 60`,
  );
});

test("a phrase is not shown again while unseen ones remain, across rounds and visits", async () => {
  const { context, page, data } = await open({ phrases: makePhrases({ humans: 23, ais: 22 }) });
  const shown = await playRound(page);
  await button(page, "Round 2 (15 phrases)").click();
  shown.push(...(await playRound(page)));
  await page.reload();
  shown.push(...(await playRound(page)));
  assert.equal(shown.length, 35);
  assert.equal(new Set(shown).size, 35, "a phrase came back");
  assert.equal(data.votes.length, 35, "a vote was thrown away as a repeat");
  await context.close();
});

// A guard, not a proof: the way of keeping the list seen must never put it in the address.
test("a long-time player's request stays short enough to be accepted", async () => {
  const phrases = makePhrases();
  const seen = JSON.stringify(phrases.slice(0, 900).map((p) => p.id));
  const { context, page, data } = await open({
    phrases,
    init: `localStorage.setItem("hoai_seen_phrases", ${JSON.stringify(seen)})`,
  });
  await button(page, "Human").waitFor();
  assert.ok(Math.max(...data.requests.map((r) => r.url.length)) < 4000);
  await context.close();
});

test("the age and writing kind a player picks are saved in the form the database accepts", async () => {
  for (const [label, value] of [
    ["under 25", "under_25"],
    ["25-40", "25_to_40"],
    ["40-60", "40_to_60"],
    ["60+", "60_plus"],
  ]) {
    const { context, page, data } = await open({ onboarded: false });
    await button(page, label).click();
    await button(page, "Business").click();
    await button(page, "Start game").click();
    await button(page, "Human").waitFor();
    const [session] = [...data.sessions.values()];
    assert.equal(session.age_bucket, value);
    assert.equal(session.primary_register, "business");
    await context.close();
  }
});

test("a double tap on Start game starts one round", async () => {
  const { context, page, data } = await open({
    onboarded: false,
    hooks: {
      before: async (u) =>
        void (u.pathname.endsWith("/sessions") && (await new Promise((r) => setTimeout(r, 300)))),
    },
  });
  await button(page, "Start game").evaluate((b) => (b.click(), setTimeout(() => b.click(), 50)));
  await button(page, "Human").waitFor();
  await page.waitForTimeout(800);
  const sessionWrites = data.requests.filter(
    (r) => r.table === "sessions" && r.method === "POST",
  ).length;
  assert.ok(sessionWrites <= 2, `${sessionWrites} session writes: two rounds were started`);
  await context.close();
});

test("the game plays when the browser blocks storage", async () => {
  const { context, page } = await open({
    onboarded: false,
    init: () =>
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("The operation is insecure.", "SecurityError");
        },
      }),
  });
  await button(page, "Skip & play").click();
  await playRound(page);
  await context.close();
});

test("a vote whose reply never comes lets the player go on", async () => {
  const { context, page } = await open({
    hooks: { before: (u, r) => u.pathname.endsWith("/votes") && r.method() === "POST" },
  });
  await guess(page, "Human");
  await page.getByText("Couldn't save your vote").waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Dismiss & continue" }).click();
  await page.locator("button:enabled", { hasText: /^(Skip|Got it|Next phrase)$/ }).click();
  await page.getByText("2 / 10", { exact: true }).waitFor();
  await context.close();
});

test("one phrase's vote split never shows on the next phrase", async () => {
  let first;
  const { context, page } = await open({
    hooks: {
      before: async (u, r, route) => {
        if (!u.pathname.endsWith("/votes") || r.method() !== "HEAD") return false;
        const id = u.searchParams.get("phrase_id");
        first ??= id;
        // The first phrase's counts come late, with 7 votes; the second's never come.
        if (id !== first) return true;
        await new Promise((d) => setTimeout(d, 1500));
        await route.fulfill({
          status: 200,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-expose-headers": "*",
            "content-range": "*/7",
          },
        });
        return true;
      },
    },
  });
  await guess(page, "Human");
  await page.locator("button:enabled", { hasText: /^(Skip|Got it|Next phrase)$/ }).click();
  await page.getByText("2 / 10", { exact: true }).waitFor();
  await guess(page, "Human");
  await page.waitForTimeout(2000);
  assert.equal(
    await page.getByText("14 votes from prior players").count(),
    0,
    "the first phrase's votes are on the second",
  );
  await context.close();
});

test("the biggest trick counts AI phrases only", async () => {
  const phrases = makePhrases().map((p) => ({
    ...p,
    tells_present: p.source_type === "human" ? ["T58"] : [],
  }));
  const { context, page } = await open({ phrases });
  await playRound(page, { wrong: true });
  assert.equal(
    await page.getByText("AI's biggest trick on you").count(),
    0,
    "human writing was called an AI trick",
  );
  await context.close();
});

test("LinkedIn sharing opens inside the tap and still makes the score card", async () => {
  const { context, page } = await open({
    init: () => {
      window.opened = [];
      window.open = (url) => (window.opened.push(url), null);
    },
  });
  await playRound(page);
  await button(page, "Share").click();
  const download = page.waitForEvent("download", { timeout: 8000 });
  download.catch(() => {});
  // iOS Safari blocks a window opened after a wait, so it has to open during the tap itself.
  const during = await button(page, "LinkedIn").evaluate((b) => (b.click(), window.opened.length));
  assert.equal(during, 1, "the LinkedIn window opened late, which phones block");
  const png = readFileSync(await (await download).path());
  assert.equal(png.readUInt32BE(16), 2400);
  assert.equal(png.readUInt32BE(20), 1260);
  await context.close();
});

test("every share goes to the live address, once", async () => {
  const { context, page } = await open({
    context: {
      ...PHONE,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1",
    },
    init: () => {
      window.shared = [];
      window.open = (url) => (window.shared.push(decodeURIComponent(url)), null);
      Object.defineProperty(navigator, "share", {
        value: async (d) => void window.shared.push(`${d.text} ${d.url ?? ""}`),
      });
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (t) => void window.shared.push(t) },
      });
    },
  });
  await playRound(page);
  for (const name of ["LinkedIn", "Twitter / X", "Threads", "Copy link", "More…"]) {
    await button(page, "Share").click();
    await button(page, name).click();
    await button(page, name).waitFor({ state: "detached" });
  }
  const shared = await page.evaluate(() => window.shared);
  assert.equal(shared.length, 5);
  for (const s of shared) {
    assert.ok(!s.includes("lovable.app"), `sent to the old address: ${s}`);
    assert.ok(s.includes("https://whatshuman.vercel.app"), `no live address: ${s}`);
  }
  for (const s of [shared[1], shared[4]])
    assert.equal(s.split("https://whatshuman.vercel.app").length - 1, 1, `address repeated: ${s}`);
  assert.equal(
    await page.getByText("lovable.app").count(),
    0,
    "the score card names the old address",
  );
  await context.close();
});

test("typing a reason does not make an iPhone zoom in", async () => {
  const { context, page } = await open();
  const human = (await page.locator("p.font-serif").first().innerText()).includes("human");
  await guess(page, human ? "Human" : "AI");
  const size = await page
    .locator("#qualitative")
    .evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  assert.ok(size >= 16, `the box is ${size}px; iOS zooms the page for anything under 16px`);
  await context.close();
});

const overlaps = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test("the theme button never covers the streak or the way back to the game", async () => {
  for (const width of [320, 375, 430, 540, 600, 700, 800]) {
    const options = { ...PHONE, viewport: { width, height: 700 } };
    const game = await open({ context: options });
    await button(game.page, "Human").waitFor();
    const theme = await button(game.page, "Toggle theme").boundingBox();
    const streak = await game.page.getByText(/^Streak/).boundingBox();
    assert.ok(!overlaps(theme, streak), `the streak is covered at ${width}px`);
    await game.context.close();
    const board = await open({ context: options, path: "/leaderboard" });
    const back = await board.page.getByRole("link", { name: "← Back to game" }).boundingBox();
    assert.ok(!overlaps(theme, back), `the way back is covered at ${width}px`);
    await board.context.close();
  }
});

test("the results open at the top on a short phone", async () => {
  const { context, page } = await open({
    context: { ...PHONE, viewport: { width: 320, height: 568 } },
  });
  await playRound(page);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await context.close();
});

test("the share box can be closed on a phone held sideways", async () => {
  const { context, page } = await open({
    context: { ...PHONE, viewport: { width: 568, height: 320 }, userAgent: "iPhone Mobile" },
    init: () => Object.defineProperty(navigator, "share", { value: async () => {} }),
  });
  await playRound(page);
  await button(page, "Share").click();
  const close = await button(page, "Close").boundingBox();
  assert.ok(close.y >= 0, `the close button sits ${-close.y}px above the screen`);
  await context.close();
});

const line = (rank, name, over = {}) => ({
  rank, name, accuracy: 90 - rank, played: 40, streak: 7, me: false, ...over,
});

test("the leaderboard's last column can be reached on a phone", async () => {
  const board = {
    qualify: 10, players: 1, me: null,
    top: [line(1, "a_twenty_letter_name", { accuracy: 91, played: 1250, streak: 31 })],
  };
  const { context, page } = await open({ path: "/leaderboard", board });
  const cell = page.getByRole("cell", { name: "31" });
  const box = await cell.boundingBox(); // on screen as it opens, with nothing to scroll
  assert.ok(box.x >= 0 && box.x + box.width <= 375, `the streak ends at ${box.x + box.width}px`);
  await context.close();
});

// WHBOARD1, 2026-12-27: the leaderboard, with a name and no account.
test("a finished round offers a place on the leaderboard, and a name takes it", async () => {
  const { context, page, data } = await open();
  await playRound(page);
  await page.getByLabel("Put your name on the leaderboard").fill("sharp_reader");
  await button(page, "Add me").click();
  await page.getByText("#1").waitFor();
  assert.match(await page.locator("main").innerText(), /sharp_reader, you're #1 of 1/);
  const join = data.requests.find((r) => r.table === "rpc/whatshuman_join");
  assert.equal(join.method, "POST");
  await page.getByRole("link", { name: "See the leaderboard" }).click();
  await page.getByRole("cell", { name: /sharp_reader/ }).waitFor();
  assert.equal(await page.getByLabel("Put your name on the leaderboard").count(), 0);
  await context.close();
});

test("a name that saved is confirmed even when the board cannot be read back", async () => {
  let reads = 0;
  const hooks = {
    before: async (url, req, route) => {
      if (!url.pathname.includes("whatshuman_board") || req.method() === "OPTIONS") return false;
      reads += 1;
      if (reads === 1) return false;
      await route.abort();
      return true;
    },
  };
  const { context, page } = await open({ hooks });
  await playRound(page);
  await page.getByLabel("Put your name on the leaderboard").fill("quiet_line");
  await button(page, "Add me").click();
  await page.getByText("You're on the leaderboard.").waitFor();
  await context.close();
});

test("a taken name and a name with a space each say what to do, and nothing is lost", async () => {
  const { context, page } = await open({ takenNames: ["alice"] });
  await playRound(page);
  const field = page.getByLabel("Put your name on the leaderboard");
  await field.fill("Alice");
  await button(page, "Add me").click();
  await page.getByText("Someone already has that name").waitFor();
  assert.equal(await field.inputValue(), "Alice");
  await field.fill("al ice");
  await button(page, "Add me").click();
  await page.getByText("with no spaces").waitFor();
  await context.close();
});

test("someone who has not finished a round is told how many guesses are left", async () => {
  const { context, page } = await open({ path: "/leaderboard" });
  await page.getByText("Make 10 more guesses and you can add your name").waitFor();
  await page.getByText("The first spot is open").waitFor();
  await context.close();
});

test("a player outside the top ten sees their row under it", async () => {
  const me = line(14, "still_learning", { me: true });
  const top = Array.from({ length: 10 }, (_, i) => line(i + 1, `player_${i + 1}`));
  const { context, page } = await open({
    path: "/leaderboard",
    board: { qualify: 10, players: 14, top, me },
  });
  await page.getByText("your place").waitFor();
  assert.match(await page.locator("tbody tr").last().innerText(), /14[\s\S]*still_learning/);
  await context.close();
});

test("a leaderboard that cannot load says so and can be tried again, and never spoils the results", async () => {
  let down = true;
  const hooks = {
    before: async (url, req, route) => {
      if (!down || !url.pathname.includes("whatshuman_board") || req.method() === "OPTIONS") return false;
      await route.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: "{}" });
      return true;
    },
  };
  const board = await open({ path: "/leaderboard", hooks });
  await board.page.getByText("The leaderboard didn't load.").waitFor();
  down = false;
  await button(board.page, "Try again").click();
  await board.page.getByText("The first spot is open").waitFor();
  await board.context.close();
  down = true;
  const game = await open({ hooks });
  await playRound(game.page);
  await button(game.page, "Share").waitFor();
  assert.equal(await game.page.getByLabel("Put your name on the leaderboard").count(), 0);
  await game.context.close();
});

test("the first screen leads to the privacy page, which says who to email and leads back", async () => {
  const { context, page } = await open({ onboarded: false });
  await page.getByRole("link", { name: "Privacy", exact: true }).click();
  await page.getByRole("heading", { name: "Privacy at What's Human?" }).waitFor();
  assert.equal(await page.locator('a[href="mailto:whit@hoplight.ai"]').count(), 1);
  await page.getByRole("link", { name: "Back to the game" }).click();
  await button(page, "Start game").waitFor();
  await context.close();
});

test("the results link the privacy page beside the name field, and the round stays on screen", async () => {
  const { context, page } = await open();
  await playRound(page);
  await page.getByLabel("Put your name on the leaderboard").waitFor();
  const [notice] = await Promise.all([
    context.waitForEvent("page"),
    page.getByRole("link", { name: "Privacy", exact: true }).click(),
  ]);
  await notice.getByRole("heading", { name: "Privacy at What's Human?" }).waitFor();
  assert.equal(await page.getByText("Round complete").count(), 1);
  await context.close();
});

test("the button under What gave it away? does not promise to save", async () => {
  const { context, page } = await open();
  await button(page, "Human").waitFor();
  const text = await page.locator("p.font-serif").first().innerText();
  await guess(page, text.includes("human") ? "Human" : "AI");
  await page.getByText("What gave it away?").waitFor();
  assert.equal(await page.getByRole("button", { name: /save/i }).count(), 0);
  await button(page, "Continue").click();
  await page.getByText(/^2 \/ \d+$/).waitFor();
  await context.close();
});

test("the first screen and the results lead to the leaderboard; nothing sits beside the streak", async () => {
  const link = (page) => page.getByRole("link", { name: /leaderboard/i });
  const first = await open({ onboarded: false });
  await link(first.page).waitFor();
  await first.context.close();
  const { context, page } = await open();
  await button(page, "Human").waitFor();
  assert.equal(await link(page).count(), 0);
  await playRound(page);
  await link(page).waitFor();
  await context.close();
});

test("tipoff words still show once a phrase has many votes", async () => {
  const { context, page } = await open({
    pastVotes: makePhrases({ humans: 900, ais: 0 }).map((p) => ({ id: p.id })),
    pastExplanations: [{ clicked_word_indices: [1] }],
  });
  while ((await page.locator("p.font-serif").first().innerText()).includes("human")) {
    await guess(page, "AI");
    await page.locator("button:enabled", { hasText: /^Next phrase$/ }).click();
    await button(page, "Human").waitFor();
  }
  await guess(page, "Human");
  await page.locator("span.bg-amber-200\\/60").waitFor();
  await context.close();
});

// One file of the app's own code, run here instead of in a page.
async function loadModule(name, databaseUrl) {
  const { build } = await import("esbuild");
  const out = await build({
    entryPoints: [new URL(`../src/lib/${name}.ts`, import.meta.url).pathname].map(decodeURIComponent), // a folder name may hold a space
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    define: {
      "import.meta.env": JSON.stringify({
        VITE_SUPABASE_URL: databaseUrl,
        VITE_SUPABASE_ANON_KEY: "key",
      }),
    },
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire("/");',
    },
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
  );
}

test("a vote whose reply stops half-way is given up on too", async () => {
  const server = createServer((_, res) => {
    res.writeHead(201, { "content-type": "application/json" });
    res.write('{"id":');
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { recordVote } = await loadModule("game", `http://127.0.0.1:${server.address().port}`);
  const vote = recordVote({ session_id: "s", phrase_id: "p", vote: "ai", was_correct: true });
  const result = await Promise.race([
    vote.then(
      () => "saved",
      () => "gave up",
    ),
    new Promise((r) => setTimeout(r, 15000, "still waiting")),
  ]);
  server.closeAllConnections();
  server.close();
  assert.equal(result, "gave up");
});

test("a double tap on the way to the next phrase does not vote on it", async () => {
  const { context, page, data } = await open();
  await button(page, "Human").waitFor();
  const human = (await page.locator("p.font-serif").first().innerText()).includes("human");
  await guess(page, human ? "AI" : "Human"); // a wrong guess: one wide button leads on
  const next = page.locator("button:enabled", { hasText: /^(Got it|Next phrase)$/ });
  await next.scrollIntoViewIfNeeded();
  // Both taps are timed inside the page: 120 ms apart, the second on whatever is there by then.
  await next.evaluate((b) => {
    b.click();
    setTimeout(
      () => [...document.querySelectorAll("button")].find((x) => x.textContent === "Human").click(),
      120,
    );
  });
  await page.waitForTimeout(500);
  assert.equal(data.votes.length, 1, "the second tap voted on a phrase nobody had read");
  await button(page, "Human").click();
  await page.waitForTimeout(300);
  assert.equal(data.votes.length, 2, "a real tap should vote");
  await context.close();
});

test("one dropped request does not end the game or lose the vote", async () => {
  const dropped = new Set();
  const { context, page, data } = await open({
    hooks: {
      before: async (u, r, route) => {
        if (r.method() !== "POST" || dropped.has(u.pathname)) return false;
        dropped.add(u.pathname);
        await route.abort("connectionreset");
        return true;
      },
    },
  });
  await guess(page, "Human");
  await page.locator("button:enabled", { hasText: /^(Skip|Got it|Next phrase)$/ }).waitFor();
  assert.equal(data.votes.length, 1);
  assert.deepEqual([...dropped], ["/rest/v1/sessions", "/rest/v1/votes"]);
  await context.close();
});

test("the vote split adds up to 100%", async () => {
  const { context, page } = await open({
    hooks: {
      before: async (u, r, route) => {
        if (!u.pathname.endsWith("/votes") || r.method() !== "HEAD") return false;
        const n = u.searchParams.get("vote") === "eq.human" ? 1 : 7;
        await route.fulfill({
          status: 200,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-expose-headers": "*",
            "content-range": `*/${n}`,
          },
        });
        return true;
      },
    },
  });
  await guess(page, "Human");
  await page.getByText("8 votes from prior players").waitFor();
  const shares = (await page.locator("span", { hasText: /^\d+%$/ }).allInnerTexts())
    .slice(-2)
    .map(parseFloat);
  assert.equal(shares[0] + shares[1], 100, `the split reads ${shares.join("% and ")}%`);
  await context.close();
});

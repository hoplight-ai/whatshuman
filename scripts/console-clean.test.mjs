// The built site loads in a real browser with no console errors.
// Run after `npm run build`:  node --test scripts/
// 2026-12-11: React error #418 (the served shell and the first client render
// differed) fired on every page load; this check holds the line on it and on
// any other console error or uncaught exception at load.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, extname, join, normalize } from "node:path";
import { chromium } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const client = join(root, "dist", "client");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
};

// Serves dist/client the way vercel.json does: a real file if there is one,
// otherwise the app shell.
function serve() {
  return createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    let file = join(client, path);
    if (!file.startsWith(client) || !existsSync(file) || statSync(file).isDirectory()) {
      file = join(client, "_shell.html");
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  });
}

let server;
let base;
let browser;

before(async () => {
  assert.ok(existsSync(join(client, "_shell.html")), "run npm run build first");
  server = serve();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server?.close(resolve));
});

async function consoleErrorsAt(path, read) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console: ${msg.text()}`);
  });
  page.on("pageerror", (err) => errors.push(`uncaught: ${err.message}`));
  await page.goto(base + path, { waitUntil: "networkidle" });
  // Give hydration and the first effects time to report.
  await page.waitForTimeout(1000);
  const seen = read ? await read(page) : null;
  await context.close();
  return read ? { errors, seen } : errors;
}

// Whit, 2026-12-12 (items 20 and 23): the name a new player meets is What's Human?, and the
// first screen says the first round is 10 phrases with more each round after.
test("the first screen shows What's Human? and the true round line, with no console errors", async () => {
  const { errors, seen } = await consoleErrorsAt("/", async (page) => {
    await page.waitForSelector("h1", { timeout: 10000 });
    return {
      title: await page.title(),
      h1: (await page.locator("h1").first().innerText()).trim(),
      text: await page.locator("body").innerText(),
    };
  });
  assert.equal(seen.title, "What's Human? Guess whether a person or AI wrote each phrase");
  assert.equal(seen.h1, "What's Human?");
  assert.ok(
    seen.text.includes("You'll see 10 short phrases to start, one at a time, and more each round after."),
    "the first screen's round line is not the approved one",
  );
  assert.ok(!seen.text.includes("30 short phrases"), "the first screen still promises 30 phrases");
  assert.deepEqual(errors, [], `console errors at /:\n${errors.join("\n")}`);
});

// whatshuman/CLAUDE.md, corpus rule 4: the model behind the phrases never reaches the browser.
// Every database call is answered here, so the test writes no session row and reads nothing live;
// it holds what the page asks for. The live response is read by the lane's live check.
test("a round's phrase request never asks for the model column", async () => {
  const context = await browser.newContext();
  await context.addInitScript(() => window.localStorage.setItem("hoai_onboarded", "1"));
  const phraseUrls = [];
  await context.route(/supabase\.co\//, (route) => {
    const url = route.request().url();
    if (url.includes("/rest/v1/phrases")) phraseUrls.push(decodeURIComponent(url));
    return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  const page = await context.newPage();
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  await context.close();
  assert.ok(phraseUrls.length > 0, "the round never asked for phrases");
  for (const u of phraseUrls) assert.ok(!u.includes("ai_model_internal"), `asked for the model column: ${u}`);
});

test("the leaderboard's title names What's Human?", async () => {
  const { seen } = await consoleErrorsAt("/leaderboard", async (page) => ({ title: await page.title() }));
  assert.equal(seen.title, "Leaderboard: What's Human?");
});

// The leaderboard's data view is missing from the live database (a 404 from Supabase,
// reported separately), which logs a console error this repo cannot fix. Until it is
// applied, this page is held to no uncaught exceptions, which is where a hydration
// mismatch shows.
test("the leaderboard loads with no uncaught exceptions", async () => {
  const errors = (await consoleErrorsAt("/leaderboard")).filter((e) => e.startsWith("uncaught:"));
  assert.deepEqual(errors, [], `uncaught exceptions at /leaderboard:\n${errors.join("\n")}`);
});

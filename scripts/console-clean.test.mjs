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

async function consoleErrorsAt(path) {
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
  await context.close();
  return errors;
}

test("the home page loads with no console errors", async () => {
  const errors = await consoleErrorsAt("/");
  assert.deepEqual(errors, [], `console errors at /:\n${errors.join("\n")}`);
});

// The leaderboard's data view is missing from the live database (a 404 from Supabase,
// reported separately), which logs a console error this repo cannot fix. Until it is
// applied, this page is held to no uncaught exceptions, which is where a hydration
// mismatch shows.
test("the leaderboard loads with no uncaught exceptions", async () => {
  const errors = (await consoleErrorsAt("/leaderboard")).filter((e) => e.startsWith("uncaught:"));
  assert.deepEqual(errors, [], `uncaught exceptions at /leaderboard:\n${errors.join("\n")}`);
});

// What a search engine or chatbot reads before any script runs.
// Run after `npm run build`:  node --test scripts/
// Search audit 2026-12-11: robots.txt, sitemap, canonical, structured data,
// the first screen's words in a <noscript>, and a share image served from this address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const client = join(root, "dist", "client");
const read = (name) => readFileSync(join(client, name), "utf8");
const SITE = "https://whatshuman.vercel.app/";

// Whit, 2026-12-12, items 20, 22 and 23 of the search audit decisions: the name is What's Human?,
// a wide share card served from this address, and the first screen says the true round length.
const NAME = "What's Human?";
const TITLE = "What's Human? Guess whether a person or AI wrote each phrase";
const ROUND_LINE = "You'll see 10 short phrases to start, one at a time, and more each round after.";
const CARD = "share-card.png";

// React writes an apostrophe as an entity; compare the words, not the bytes.
const decode = (s) =>
  s
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

// Every content value of <meta {attr}="{key}">, decoded.
function metas(html, attr, key) {
  const out = [];
  for (const m of html.matchAll(/<meta\s+([^>]*?)\/?>/g)) {
    const a = m[1];
    if (!a.includes(`${attr}="${key}"`)) continue;
    const c = a.match(/content="([^"]*)"/);
    if (c) out.push(decode(c[1]));
  }
  return out;
}

const pngSize = (buf) =>
  buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 ? { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) } : null;

test("the build exists", () => {
  assert.ok(existsSync(join(client, "_shell.html")), "run npm run build first");
});

test("the page names a tab icon, a home-screen icon and a manifest, and each file is served", () => {
  const html = read("_shell.html");
  for (const [rel, file, px] of [["icon", "icon-192.png", 192], ["apple-touch-icon", "apple-touch-icon.png", 180]]) {
    const tag = (html.match(/<link[^>]*>/g) || []).find((t) => t.includes(`rel="${rel}"`));
    assert.ok(tag?.includes(`href="/${file}"`), `${rel} link missing`);
    assert.deepEqual(pngSize(readFileSync(join(client, file))), { w: px, h: px });
  }
  assert.match(html, /<link[^>]*rel="manifest"[^>]*>/);
  for (const i of JSON.parse(read("manifest.json")).icons) assert.ok(existsSync(join(client, i.src.slice(1))), i.src);
});

test("robots.txt is a real file that allows all and names the sitemap", () => {
  assert.ok(existsSync(join(client, "robots.txt")), "dist/client/robots.txt missing");
  const body = read("robots.txt");
  assert.match(body, /^User-agent: \*$/m);
  assert.match(body, /^Allow: \/$/m);
  assert.match(body, /^Sitemap: https:\/\/whatshuman\.vercel\.app\/sitemap\.xml$/m);
});

// 2026-12-18, chatbot readiness: each answer-engine crawler is named and allowed, and an llms.txt
// says what the game is. Nothing in either file may block a path.
const AI_BOTS = ["OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "PerplexityBot"];

test("robots.txt names and allows every answer-engine crawler and disallows nothing", () => {
  const body = read("robots.txt");
  for (const bot of AI_BOTS) {
    assert.match(body, new RegExp(`^User-agent: ${bot}\\r?\\nAllow: /\\r?$`, "m"), `${bot} not allowed`);
  }
  assert.doesNotMatch(body, /^Disallow:/m);
});

test("llms.txt is a real file in llmstxt.org shape that never names the AI model", () => {
  assert.ok(existsSync(join(client, "llms.txt")), "dist/client/llms.txt missing");
  const body = read("llms.txt");
  assert.match(body, /^# What's Human\?\n\n> \S/, "needs an H1 title then a > summary");
  assert.ok(body.includes(SITE), "llms.txt should link the home page");
  assert.doesNotMatch(body, /qwen|gpt|claude|llama|gemini|mistral/i, "never name the model");
  assert.doesNotMatch(body, /\$\d|\bfree\b/i, "the site states no price");
});

test("sitemap.xml lists exactly one address, the home page", () => {
  assert.ok(existsSync(join(client, "sitemap.xml")), "dist/client/sitemap.xml missing");
  const locs = [...read("sitemap.xml").matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, [SITE]);
});

test("the served page names its canonical address", () => {
  assert.ok(read("_shell.html").includes(`<link rel="canonical" href="${SITE}"`));
});

test("the served page carries WebSite structured data", () => {
  const html = read("_shell.html");
  assert.ok(html.includes("application/ld+json"), "no structured data");
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, "structured data block not parseable");
  const data = JSON.parse(m[1]);
  assert.equal(data["@type"], "WebSite");
  assert.equal(data.name, NAME);
  assert.equal(data.url, SITE);
});

test("the first screen's words are served in a <noscript>", () => {
  const html = read("_shell.html");
  const m = html.match(/<noscript>([\s\S]*?)<\/noscript>/);
  assert.ok(m, "no <noscript> block");
  const words = decode(m[1]);
  assert.ok(words.includes(`<h1>${NAME}</h1>`), "the heading is not What's Human?");
  assert.ok(words.includes(ROUND_LINE), "the round line is not the approved one");
  assert.ok(!words.includes("30 short phrases"), "the first screen still promises 30 phrases");
  assert.ok(!words.includes("Human or AI?"), "the old name is still served");
  assert.ok(words.includes("A perception game for the LLM era."));
  assert.ok(words.includes("Some were written by humans. Some were generated by AI."));
  assert.ok(words.includes("Your job: trust your gut and call each one."));
});

test("the home page does not carry noindex", () => {
  assert.ok(!/name="robots" content="noindex"/.test(read("_shell.html")));
});

test("the share image is served from this address", () => {
  const html = read("_shell.html");
  assert.deepEqual(metas(html, "property", "og:image"), [SITE + CARD]);
  assert.deepEqual(metas(html, "name", "twitter:image"), [SITE + CARD]);
  assert.ok(!html.includes("r2.dev"), "an old builder image address is still served");
});

test("the page title and every name tag say What's Human?", () => {
  const html = read("_shell.html");
  const titles = [...html.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => decode(m[1]));
  assert.deepEqual(titles, [TITLE]);
  assert.deepEqual(metas(html, "property", "og:title"), [NAME]);
  assert.deepEqual(metas(html, "property", "og:site_name"), [NAME]);
  assert.deepEqual(metas(html, "name", "twitter:title"), [NAME]);
  assert.deepEqual(metas(html, "name", "apple-mobile-web-app-title"), [NAME]);
  assert.ok(!decode(html).includes("Human or AI?"), "the old name is still in the served page");
  // The first round is 10 phrases, so no tag or word in the page may promise 30 (code review round 2).
  assert.ok(!/\b30 (short )?phrases\b/.test(decode(html)), "the served page still promises 30 phrases");
  assert.ok(!html.includes("\u2014"), "an em dash is in the served page");
});

test("the share card is a 1200 by 630 PNG shown large", () => {
  const html = read("_shell.html");
  assert.deepEqual(metas(html, "name", "twitter:card"), ["summary_large_image"]);
  assert.deepEqual(metas(html, "property", "og:image:width"), ["1200"]);
  assert.deepEqual(metas(html, "property", "og:image:height"), ["630"]);
  assert.deepEqual(metas(html, "property", "og:image:type"), ["image/png"]);
  const alt = metas(html, "property", "og:image:alt");
  assert.equal(alt.length, 1);
  assert.ok(alt[0].includes(NAME), "the card's alt text does not name the game");
  assert.ok(existsSync(join(client, CARD)), `dist/client/${CARD} missing`);
  const buf = readFileSync(join(client, CARD));
  assert.deepEqual(pngSize(buf), { w: 1200, h: 630 });
  assert.ok(buf.length < 300 * 1024, `the card is ${buf.length} bytes; WhatsApp skips images over 300 KB`);
});

// whatshuman/CLAUDE.md, corpus rule 4: the model behind the phrases is never exposed in the game UI
// or API responses. The legal agent found the phrase request asking for that column (2026-12-12).
test("the built client code never asks for the model column", () => {
  const assets = join(client, "assets");
  const hits = readdirSync(assets)
    .filter((f) => f.endsWith(".js"))
    .filter((f) => readFileSync(join(assets, f), "utf8").includes("ai_model_internal"));
  assert.deepEqual(hits, [], `the model column is named in: ${hits.join(", ")}`);
  assert.ok(!read("_shell.html").includes("ai_model_internal"));
});

test("the round line matches how the code grows rounds", () => {
  // Unset VITE_ROUND_LENGTH (live, read 2026-12-12 from the served bundle) means 10, then 5 more a round up to 30.
  const game = readFileSync(join(root, "src", "lib", "game.ts"), "utf8");
  assert.match(game, /envLen > 0 \? Math\.floor\(envLen\) : 10;/);
  assert.match(game, /ROUND_INCREMENT = 5;/);
  const onboarding = readFileSync(join(root, "src", "components", "onboarding.tsx"), "utf8");
  assert.ok(!onboarding.includes("30 short phrases"), "the first screen still promises 30 phrases");
});

// item_4033, 2026-12-24: the first screen promised a comparison with "others like you", but the game
// ranks everyone on one shared board and never compares by age or kind of writing.
test("the first screen promises no comparison the game does not make", () => {
  const onboarding = readFileSync(join(root, "src", "components", "onboarding.tsx"), "utf8");
  assert.ok(!/others like you|people like you|players like you|stack up/i.test(onboarding), "the first screen promises a comparison by kind of player");
  assert.ok(onboarding.includes("Two optional questions about you. Your answers are saved with your guesses."), "the first screen does not say what the two questions are for");
});

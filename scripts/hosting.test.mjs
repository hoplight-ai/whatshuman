// The hosting rules in vercel.json and the repo's own guard, read as files. No build, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));

test("page addresses get the app; a missing built file is a plain 404", () => {
  const { rewrites } = read("vercel.json");
  assert.equal(rewrites.length, 1);
  const rule = new RegExp(`^${rewrites[0].source}$`);
  for (const page of ["/", "/leaderboard", "/nope", "/assets"])
    assert.ok(rule.test(page), `${page} should get the app`);
  // Answering an old script's address with a web page strands tabs left open across a deploy.
  assert.ok(!rule.test("/assets/leaderboard-old.js"));
});

test("installing the repo turns the secret check on", () => {
  assert.match(read("package.json").scripts.prepare ?? "", /core\.hooksPath \.githooks/);
});

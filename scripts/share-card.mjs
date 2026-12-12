// Draws the share card: public/share-card.png, 1200 by 630.
//   node scripts/share-card.mjs                         the approved card
//   node scripts/share-card.mjs --layout centred --out <file.png>   the centred alternative
// Whit, 2026-12-12, item 22 of the search audit decisions: a wide card named What's Human?, as on
// the decision page (change C): the name in a serif on one line, left aligned, on a dark ground, with
// a Human button outlined in green and an AI button outlined in blue below it.
// The centred layout stacks the same elements in the centre square, so a preview that crops the card
// to a square (the iMessage compose box) keeps them whole; it is drawn only for his choice and is not
// served until he says yes to it.
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { statSync } from "node:fs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const layout = arg("--layout", "approved");
if (!["approved", "centred"].includes(layout)) throw new Error(`unknown layout ${layout}`);
const out = resolve(arg("--out", join(root, "public", "share-card.png")));
const W = 1200;
const H = 630;
// The centre square a square crop keeps, less a 40 px margin.
const SAFE = { left: (W - H) / 2 + 40, right: (W + H) / 2 - 40, top: 40, bottom: H - 40 };
// The decision page's card (quick-tools, files-whats-human-search-mockup-2026-12-11/share-card-whats-human.png).
const C = { ground: "#0d1117", ink: "#e6edf3", human: "#3fb950", ai: "#58a6ff" };

const css = {
  approved: `
  body { align-items: flex-start; padding-left: 110px; }
  h1 { font-size: 130px; }
  .row { gap: 30px; margin-top: 62px; }
  .b { height: 100px; border-radius: 16px; border-width: 2px; font-size: 40px; padding: 0 64px; }`,
  centred: `
  body { align-items: center; }
  h1 { font-size: 138px; text-align: center; }
  .row { gap: 24px; margin-top: 48px; }
  .b { width: 214px; height: 92px; border-radius: 18px; border-width: 4px; font-size: 40px; }`,
}[layout];

const name = layout === "approved" ? "What's Human?" : "What's<br>Human?";
const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lora:wght@500&family=Inter:wght@500&display=block">
<style>
  html, body { margin: 0; }
  body { box-sizing: border-box; width: ${W}px; height: ${H}px; background: ${C.ground}; color: ${C.ink};
         display: flex; flex-direction: column; justify-content: center; }
  h1 { font-family: "Lora", Georgia, serif; font-weight: 500; line-height: 1; letter-spacing: -0.005em; margin: 0; white-space: nowrap; }
  .row { display: flex; }
  .b { box-sizing: border-box; border-style: solid; background: transparent; display: flex; align-items: center;
       justify-content: center; font-family: "Inter", system-ui, sans-serif; font-weight: 500; line-height: 1; }
  .h { border-color: ${C.human}; }
  .a { border-color: ${C.ai}; }
  ${css}
</style></head><body>
  <h1 id="name">${name}</h1>
  <div class="row" id="row"><div class="b h">Human</div><div class="b a">AI</div></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
const faces = await page.evaluate(() => [document.fonts.check('500 100px "Lora"'), document.fonts.check('500 40px "Inter"')]);
if (!faces.every(Boolean)) throw new Error(`a face did not load (Lora, Inter): ${faces}`);

// Measure the drawn text, not the boxes around it.
const boxes = await page.evaluate(() => {
  const r = document.createRange();
  r.selectNodeContents(document.getElementById("name"));
  const n = r.getBoundingClientRect();
  const b = document.getElementById("row").getBoundingClientRect();
  const pick = (x) => ({ left: x.left, right: x.right, top: x.top, bottom: x.bottom });
  return { name: pick(n), buttons: pick(b) };
});
for (const [k, b] of Object.entries(boxes)) {
  const onCard = b.left >= 40 && b.right <= W - 40 && b.top >= 40 && b.bottom <= H - 40;
  const inSquare = b.left >= SAFE.left && b.right <= SAFE.right && b.top >= SAFE.top && b.bottom <= SAFE.bottom;
  console.log(
    `${k}: ${Math.round(b.left)}-${Math.round(b.right)} x ${Math.round(b.top)}-${Math.round(b.bottom)}, ` +
      `${inSquare ? "whole in" : "cut by"} a centred square crop`,
  );
  if (!onCard) throw new Error(`${k} runs into the card's 40 px edge`);
  if (layout === "centred" && !inSquare) throw new Error(`${k} falls outside the centre square ${JSON.stringify(SAFE)}`);
}

await page.screenshot({ path: out, type: "png", omitBackground: false });
await browser.close();
console.log(`${out} ${statSync(out).size} bytes`);

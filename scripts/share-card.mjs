// Draws the share card: public/share-card.png, 1200 by 630.
//   node scripts/share-card.mjs
// Whit, 2026-12-12, item 22 of the search audit decisions: a wide card named What's Human?, as on
// the decision page (change C). The name and the two vote buttons sit stacked in the centre square,
// so a preview that crops the card to a square (the iMessage compose box) still shows them whole.
// Colours and faces are the game's: its dark ground, Lora for the name, Inter for the buttons, and
// the game's Human and AI colours on the button outlines (src/styles.css, dark theme).
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { statSync } from "node:fs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "share-card.png");
const W = 1200;
const H = 630;
// The centre square a square crop keeps, less a 40 px margin.
const SAFE = { left: (W - H) / 2 + 40, right: (W + H) / 2 - 40, top: 40, bottom: H - 40 };

const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lora:wght@500&family=Inter:wght@600&display=block">
<style>
  html, body { margin: 0; }
  body { width: ${W}px; height: ${H}px; background: oklch(0.16 0.015 250); color: oklch(0.97 0.005 250);
         display: flex; flex-direction: column; align-items: center; justify-content: center; }
  h1 { font: 500 138px/1 "Lora", Georgia, serif; letter-spacing: -0.01em; margin: 0; text-align: center; }
  .row { display: flex; gap: 24px; margin-top: 48px; }
  .b { box-sizing: border-box; width: 214px; height: 92px; border-radius: 18px; border: 4px solid;
       background: oklch(0.21 0.02 255); display: flex; align-items: center; justify-content: center;
       font: 600 40px/1 "Inter", system-ui, sans-serif; }
  .h { border-color: oklch(0.72 0.16 40); }
  .a { border-color: oklch(0.72 0.17 270); }
</style></head><body>
  <h1 id="name">What's<br>Human?</h1>
  <div class="row" id="row"><div class="b h">Human</div><div class="b a">AI</div></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
const faces = await page.evaluate(() => [document.fonts.check('500 138px "Lora"'), document.fonts.check('600 40px "Inter"')]);
if (!faces.every(Boolean)) throw new Error(`a face did not load (Lora, Inter): ${faces}`);

// Every text box must sit inside the safe square; measure the drawn text, not the boxes around it.
const boxes = await page.evaluate(() => {
  const rect = (el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const b = r.getBoundingClientRect();
    return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
  };
  const row = document.getElementById("row").getBoundingClientRect();
  return { name: rect(document.getElementById("name")), buttons: { left: row.left, right: row.right, top: row.top, bottom: row.bottom } };
});
for (const [k, b] of Object.entries(boxes)) {
  const inside = b.left >= SAFE.left && b.right <= SAFE.right && b.top >= SAFE.top && b.bottom <= SAFE.bottom;
  console.log(`${k}: ${Math.round(b.left)}-${Math.round(b.right)} x ${Math.round(b.top)}-${Math.round(b.bottom)} ${inside ? "inside" : "OUTSIDE"} the centre square`);
  if (!inside) throw new Error(`${k} falls outside the centre square ${JSON.stringify(SAFE)}`);
}

await page.screenshot({ path: out, type: "png", omitBackground: false });
await browser.close();
console.log(`${out} ${statSync(out).size} bytes`);

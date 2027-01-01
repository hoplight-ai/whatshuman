// Draws the tab and home-screen icons: public/apple-touch-icon.png (180), icon-192.png, icon-512.png.
//   node scripts/icons.mjs
// The share card's look (scripts/share-card.mjs) cut down to what reads at tab size: the question mark
// in Lora on the dark ground, with the green Human and blue AI from the two buttons as bars below it.
// Square corners on purpose: a phone rounds them itself. Added 2027-01-01, after the monthly page test
// found the site with no icon three times running.
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lora:wght@500&display=block">
<style>
  html, body { margin: 0; }
  body { width: 100vw; height: 100vh; background: #0d1117; position: relative; overflow: hidden; }
  .q { position: absolute; left: 0; right: 0; top: 7vw; text-align: center; color: #e6edf3; font: 500 72vw/1 "Lora", Georgia, serif; }
  .b { position: absolute; top: 82vw; height: 7vw; width: 27vw; border-radius: 3.5vw; }
</style></head><body>
<div class="q">?</div><div class="b" style="left:21vw;background:#3fb950"></div><div class="b" style="left:52vw;background:#58a6ff"></div>
</body></html>`;

const browser = await chromium.launch();
for (const [name, size] of [["apple-touch-icon", 180], ["icon-192", 192], ["icon-512", 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  if (!(await page.evaluate(() => document.fonts.check('500 100px "Lora"')))) throw new Error("Lora did not load");
  await page.screenshot({ path: join(out, `${name}.png`), type: "png" });
  console.log(name, size);
  await page.close();
}
await browser.close();

// THE CRAWLER COUNT FOR WHAT'S HUMAN (BOTCOUNT1, 2026-12-14). Vercel Routing Middleware.
//
// Whit, 2026-12-12: "i want max analytics gathering across all my properties and products." The
// site's visit counter is a browser script, and crawlers run no scripts, so this file counts a known
// crawler fetching a page, on the server (lib/crawler.mjs, copied from In My Backyard).
//
// This file NEVER answers a request. It returns nothing, so every request goes on exactly as it did
// before this file existed: the static files, the rewrite of every address to /_shell.html in
// vercel.json, the headers and the cache are untouched. A person's request is classified (method,
// host, path, user-agent: no network, no await) and gets no row. A known crawler's page fetch on
// whatshuman.vercel.app is posted to hoplight.ai after the answer, with the platform's waitUntil,
// a 3 second timeout and every error swallowed.
//
// The matcher keeps the middleware off every file with a dot in its name (the built scripts, styles,
// images, robots.txt, sitemap.xml, /_shell.html itself), off /assets/, off any /api/ and off Vercel's
// own /_ paths, so it runs for page addresses only. Every page address is the app shell, so a 404 is
// drawn by the app in the browser and cannot be told apart here; it is counted like any page.
//
// The runtime is named: a project with no framework runs an unnamed middleware on Node, where Vercel's
// loader refused ESM imports (measured on In My Backyard's first deployment, 2026-12-06).
// Gate: npm run test:crawler.
import { crawlerRow, countCrawler } from './lib/crawler.mjs';

export const config = { matcher: ['/((?!_|api/|assets/|.*\\.).*)'], runtime: 'edge' };

export default function middleware(request, context) {
  try {
    const row = crawlerRow(request);
    if (row) countCrawler(row, undefined, context);
  } catch {
    // counting is never allowed to touch the page
  }
}

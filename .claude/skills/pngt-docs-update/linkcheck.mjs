// usage: node linkcheck.mjs <distDir>
// Checks that every same-site link in the main content of a built docs page resolves, anchors included.
// Exits 1 if any link is broken.
import fs from 'node:fs';
import path from 'node:path';

const dist = process.argv[2];
if (!dist) {
  console.error('usage: node linkcheck.mjs <distDir>');
  process.exit(2);
}

const pages = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name === 'index.html') pages.push(p);
  }
})(path.join(dist, 'docs'));

const ids = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
let bad = 0;
let checked = 0;
for (const file of pages) {
  const html = fs.readFileSync(file, 'utf8');
  const route = '/' + path.relative(dist, path.dirname(file)).split(path.sep).join('/') + '/';
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  for (const [, href] of main.matchAll(/<a [^>]*href="([^"]+)"/g)) {
    if (/^(https?:|mailto:)/.test(href)) continue;
    checked++;
    const [target, anchor] = href.split('#');
    const targetRoute = target || route;
    const targetFile = path.join(dist, targetRoute, targetRoute.endsWith('/') ? 'index.html' : '');
    if (!fs.existsSync(targetFile)) {
      console.log(`${route}: ${href} -> no page`);
      bad++;
    } else if (anchor && !ids(fs.readFileSync(targetFile, 'utf8')).has(decodeURIComponent(anchor))) {
      console.log(`${route}: ${href} -> no #${anchor}`);
      bad++;
    }
  }
}
console.log(`${pages.length} pages, ${checked} links checked, ${bad} broken`);
process.exit(bad ? 1 : 0);

// Writes a CSV of businesses that still need a logo (and, optionally, a website), to hand to a
// scraping run. Results go back in enrich/<dataset>-logos.csv (lead_id, website, logo_url),
// then `npm run build:data && npm run upload:data`. Everything under enrich/ is git-ignored.
//
//   npm run export:scrape -- ontario                      every business with a website and no logo
//   npm run export:scrape -- ontario --city Hamilton --category plumbing
//   npm run export:scrape -- ontario --no-website          also those with no website (find one first)
//   npm run export:scrape -- ontario --limit 2000
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const ds = args.find((a) => !a.startsWith('--')) || 'ontario';
const opt = (k) => {
  const i = args.indexOf('--' + k);
  return i >= 0 ? args[i + 1] : null;
};
const city = opt('city')?.toLowerCase();
const category = opt('category')?.toLowerCase();
const limit = Number(opt('limit')) || Infinity;
const withoutSite = args.includes('--no-website');

const file = path.join('public', 'data', `${ds}.json`);
if (!fs.existsSync(file)) {
  console.error(`${file} is missing: run \`npm run build:data\` first.`);
  process.exit(1);
}
const idx = JSON.parse(fs.readFileSync(file, 'utf8'));
const logosFile = path.join('public', 'data', `${ds}-logos.json`);
const logos = fs.existsSync(logosFile) ? JSON.parse(fs.readFileSync(logosFile, 'utf8')) : {};
const F = Object.fromEntries(idx.fields.map((f, i) => [f, i]));
const cats = idx.dict.cats;
const cities = idx.dict.cities;

const esc = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const out = [['lead_id', 'business', 'category', 'city', 'phone', 'website'].join(',')];
let n = 0;
for (const r of idx.rows) {
  if (n >= limit) break;
  const id = r[F.id];
  if (logos[id]) continue;
  const site = r[F.website];
  if (!site && !withoutSite) continue;
  const cat = cats[r[F.cat]];
  const c = cities[r[F.city]] ?? '';
  if (city && c.toLowerCase() !== city) continue;
  if (category && !cat.slug.toLowerCase().includes(category) && !cat.label.toLowerCase().includes(category)) continue;
  out.push([id, r[F.name], cat.label, c, r[F.phone], site].map(esc).join(','));
  n++;
}
const dir = path.join('enrich', 'to-scrape');
fs.mkdirSync(dir, { recursive: true });
const name = [ds, city, category, withoutSite ? 'all' : 'with-website'].filter(Boolean).join('-').replace(/[^a-z0-9-]+/gi, '_');
const dest = path.join(dir, `${name}.csv`);
fs.writeFileSync(dest, out.join('\r\n'));
console.log(`Wrote ${n} businesses to ${dest}`);

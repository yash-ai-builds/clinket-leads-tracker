// Uploads public/data/*.json (made by `npm run build:data`) to the private Supabase bucket "lead-data".
// Needs SUPABASE_SERVICE_ROLE_KEY and VITE_SUPABASE_URL in .env.local (never commit that file).
//   npm run upload:data
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const env = { ...process.env };
if (existsSync('.env.local'))
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }

const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local first (see .env.example).');
  process.exit(1);
}

const dir = 'public/data';
if (!existsSync(join(dir, 'manifest.json'))) {
  console.error('public/data is empty: run `npm run build:data` first.');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
// upload the manifest last, so the app never sees a manifest for files that aren't there yet
files.sort((a, b) => (a === 'manifest.json') - (b === 'manifest.json') || a.localeCompare(b));

let done = 0;
async function put(f) {
  const body = readFileSync(join(dir, f));
  const { error } = await supabase.storage.from('lead-data').upload(f, body, { upsert: true, contentType: 'application/json', cacheControl: '300' });
  if (error) throw new Error(`${f}: ${error.message}`);
  console.log(`  ${++done}/${files.length}  ${f}  (${(body.length / 1e6).toFixed(1)} MB)`);
}

const rest = files.filter((f) => f !== 'manifest.json');
for (let k = 0; k < rest.length; k += 4) await Promise.all(rest.slice(k, k + 4).map(put));
await put('manifest.json');
console.log('Done. The app will load the new data on next refresh.');

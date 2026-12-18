// Downloads a full backup of the team's progress from Supabase to backups/<date-time>/ on this computer.
// backups/ is git-ignored: it never goes to GitHub. Needs VITE_SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY in .env.local (never commit that file).
//   npm run backup
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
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
const supabase = createClient(url, key, { auth: { persistSession: false } });

const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const dir = join('backups', stamp);
mkdirSync(dir, { recursive: true });

async function all(table, order) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').order(order).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}

const tables = [
  ['lead_progress', 'lead_id'],
  ['lead_progress_log', 'id'],
  ['app_settings', 'key'],
  ['app_settings_log', 'id'],
  ['team_members', 'email'],
];
let ok = true;
for (const [t, order] of tables) {
  try {
    const rows = await all(t, order);
    writeFileSync(join(dir, `${t}.json`), JSON.stringify(rows));
    console.log(`${t}: ${rows.length} rows`);
  } catch (e) {
    ok = false;
    console.error(String(e.message || e));
  }
}
console.log(ok ? `Backup saved in ${dir}` : `Partial backup in ${dir} (see errors above; run supabase/migrations/002_go_live.sql if tables are missing)`);
process.exit(ok ? 0 : 1);

// Clinket setup: creating provider accounts in the admin suite from data we already have.
// Separate from outreach (status): a lead can be set up without anyone contacting the business.
import { FLAG, loadDetails, type Dataset, type LeadDetail } from './data';
import { download } from './export';
import type { Pipeline, PipelineEntry } from './store';

export const SETUP_STAGES = [
  { id: 'created', label: 'Account created', short: 'Created', hint: 'Added in the admin suite (Provider Setup or Provider import)' },
  { id: 'profile', label: 'Profile filled', short: 'Profile', hint: 'Services, prices, hours and photos added' },
  { id: 'live', label: 'Live on Clinket', short: 'Live', hint: 'Page is published and bookable' },
] as const;
export type SetupStage = (typeof SETUP_STAGES)[number]['id'] | 'skip';
export const SETUP_LABEL: Record<SetupStage, string> = { created: 'Account created', profile: 'Profile filled', live: 'Live on Clinket', skip: 'Skipped' };
export const SETUP_COLOR: Record<SetupStage, string> = { created: '#7fb0e3', profile: '#3a7fc9', live: '#0aac23', skip: '#b5b5b5' };
export const setupIndex = (k?: SetupStage) => (k ? SETUP_STAGES.findIndex((s) => s.id === k) : -1);

/** Can we create a login for this business without asking them anything? */
export const READY = 0; // unique email or unique mobile number
export const CHECK = 1; // only a landline / shared number or shared email: check before using it
export const MISSING = 2; // no email, no phone
export const READINESS_LABEL = ['Ready', 'Check first', 'No contact info'] as const;

export type SetupInfo = {
  readiness: Uint8Array;
  uniqueEmail: Uint8Array; // 1 = email not used by any other lead
  uniqueMobile: Uint8Array; // 1 = mobile number not used by any other lead
};

const phoneKey = (p: string) => p.replace(/\D/g, '').slice(-10);
export const isMobileNumber = (d: Dataset, i: number, phone = d.phone[i]) =>
  !!phone && (d.meta.country === 'IN' ? /^[6-9]\d{9}$/.test(phoneKey(phone)) : (d.flags[i] & FLAG.mobile) !== 0);

const cache = new WeakMap<Dataset, SetupInfo>();
export function setupInfo(d: Dataset): SetupInfo {
  const hit = cache.get(d);
  if (hit) return hit;
  // Logins must be unique, so count how many leads share each email / number.
  const emails = new Map<string, number>();
  const phones = new Map<string, number>();
  for (let i = 0; i < d.n; i++) {
    const e = d.email[i].toLowerCase();
    if (e) emails.set(e, (emails.get(e) ?? 0) + 1);
    const p = phoneKey(d.phone[i]);
    if (p.length >= 10) phones.set(p, (phones.get(p) ?? 0) + 1);
  }
  const readiness = new Uint8Array(d.n);
  const uniqueEmail = new Uint8Array(d.n);
  const uniqueMobile = new Uint8Array(d.n);
  for (let i = 0; i < d.n; i++) {
    const e = d.email[i].toLowerCase();
    const p = phoneKey(d.phone[i]);
    if (e && emails.get(e) === 1) uniqueEmail[i] = 1;
    if (p.length >= 10 && phones.get(p) === 1 && !(d.flags[i] & FLAG.sharedPhone) && isMobileNumber(d, i)) uniqueMobile[i] = 1;
    readiness[i] = uniqueEmail[i] || uniqueMobile[i] ? READY : e || p.length >= 7 ? CHECK : MISSING;
  }
  const info = { readiness, uniqueEmail, uniqueMobile };
  cache.set(d, info);
  return info;
}

// ---------------------------------------------------------------- "Add a provider" form values
const HONORIFIC = /^(dr|mr|mrs|ms|miss|shri|smt|sri|prof|er|adv)\.?$/i;
export function splitName(full: string | null | undefined) {
  const parts = (full ?? '').replace(/\(.*?\)/g, ' ').split(/[\s,]+/).filter(Boolean);
  while (parts.length > 1 && HONORIFIC.test(parts[0])) parts.shift();
  if (!parts.length) return { first: '', last: '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

export type ProviderForm = {
  email: string;
  phone: string; // national number, digits only
  first: string;
  last: string;
  dial: string; // +1 / +91
  country: 'ca' | 'in';
  experience: 'Business';
  business: string;
};

export function providerForm(d: Dataset, i: number, det?: LeadDetail | null): ProviderForm {
  const info = setupInfo(d);
  const emails = det?.emails?.length ? det.emails : d.email[i] ? [d.email[i]] : [];
  const phones = det?.phones?.length ? det.phones : d.phone[i] ? [d.phone[i]] : [];
  // Prefer a mobile number (the owner signs in with a text code).
  const phone = phones.find((p) => isMobileNumber(d, i, p)) ?? phones[0] ?? '';
  const { first, last } = splitName(det?.owner);
  return {
    email: (info.uniqueEmail[i] ? d.email[i] : emails[0] ?? '').toLowerCase(),
    phone: phoneKey(phone),
    first,
    last,
    dial: d.meta.country === 'IN' ? '+91' : '+1',
    country: d.meta.country === 'IN' ? 'in' : 'ca',
    experience: 'Business',
    business: d.name[i],
  };
}

export const ADMIN_URL: string = import.meta.env.VITE_CLINKET_ADMIN_URL || 'https://admin.dev.clinket.com/provider-accounts';

// ---------------------------------------------------------------- export for the admin suite's Provider import
const esc = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function exportProviderCsv(d: Dataset, idx: number[], name: string, onProgress?: (p: number) => void) {
  const det = await loadDetails(d, idx.map((i) => d.id[i]), onProgress);
  const header = ['email', 'phone_number', 'first_name', 'last_name', 'dialling_code', 'country', 'experience', 'business_name', 'city', 'lead_id'];
  const rows = [header.join(',')];
  for (const i of idx) {
    const f = providerForm(d, i, det.get(d.id[i]));
    rows.push([f.email, f.phone, f.first, f.last, f.dial, f.country, 'business', f.business, d.cities[d.city[i]] ?? '', d.id[i]].map(esc).join(','));
  }
  download(`${name}.csv`, rows.join('\r\n'));
}

// ---------------------------------------------------------------- counts
export type SetupCounts = { ready: number; check: number; missing: number; created: number; profile: number; live: number; skip: number };
export function countSetup(d: Dataset, idx: ArrayLike<number>, pipeline: Pipeline): SetupCounts {
  const { readiness } = setupInfo(d);
  const c: SetupCounts = { ready: 0, check: 0, missing: 0, created: 0, profile: 0, live: 0, skip: 0 };
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    const st = pipeline[d.id[i]]?.k;
    if (st) c[st]++;
    else c[(['ready', 'check', 'missing'] as const)[readiness[i]]]++;
  }
  return c;
}

/** Setup steps people took since `since` (ms), per person. Steps that were undone later don't count. */
export function setupsBy(pipeline: Pipeline, since: number) {
  const by = new Map<string, Record<SetupStage, number>>();
  for (const e of Object.values(pipeline) as PipelineEntry[]) {
    if (!e.k || (e.ku ?? 0) < since) continue;
    const cur = setupIndex(e.k);
    const done = new Map<SetupStage, string>(); // stage -> who did it (latest)
    for (const h of e.h ?? []) if (h.k && h.k !== 'none' && h.t >= since) done.set(h.k, h.by ?? '?');
    for (const [k, who] of done) {
      if (e.k === 'skip' ? k !== 'skip' : k === 'skip' || setupIndex(k) > cur) continue;
      const r = by.get(who) ?? { created: 0, profile: 0, live: 0, skip: 0 };
      r[k]++;
      by.set(who, r);
    }
  }
  return by;
}

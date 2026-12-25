// Clinket profiles: which businesses we have put on Clinket, from data we already have.
// Separate from outreach (status): a profile can be made without contacting the business.
import { FLAG, loadDetails, type Dataset, type LeadDetail } from './data';
import { download } from './export';
import { STATUS_LABEL, useStore, type Pipeline, type PipelineEntry } from './store';

// ---------------------------------------------------------------- stages
// adding  = someone is making it right now (claimed, so nobody else does it too)
// created = the account exists but the profile still needs work
// live    = done: it's on Clinket
// skip    = we're not adding this business (reason in kn)
export type SetupStage = 'adding' | 'created' | 'live' | 'skip';
export type Stage = SetupStage | 'none';

export const STAGE: Record<Stage, { label: string; short: string; color: string; soft: string; hint: string }> = {
  none: { label: 'Not on Clinket', short: 'Not on Clinket', color: '#9aa1a9', soft: '#f3f4f5', hint: 'No Clinket profile yet' },
  adding: { label: 'Being added', short: 'Being added', color: '#c27c00', soft: '#fff3d6', hint: 'Someone on the team is making this profile now' },
  created: { label: 'Profile unfinished', short: 'Unfinished', color: '#3a7fc9', soft: '#e7f0fb', hint: 'The account exists, but the profile still needs work' },
  live: { label: 'On Clinket', short: 'On Clinket', color: '#0a8f1f', soft: '#e6f8e9', hint: 'This business has a Clinket profile' },
  skip: { label: 'Not adding', short: 'Not adding', color: '#8a8a8a', soft: '#f1f1f1', hint: 'We decided not to add this business' },
};

/** Older data used 'profile' for an unfinished profile. */
export const normStage = (k: string | undefined | null): SetupStage | undefined =>
  !k ? undefined : k === 'profile' ? 'created' : (k as SetupStage);
export const stageOf = (e: PipelineEntry | undefined): Stage => normStage(e?.k) ?? 'none';
/** A claim ("My list") older than this is treated as abandoned: anyone can pick the lead up. */
export const CLAIM_MS = 3 * 24 * 3600 * 1000;
export const claimActive = (e: PipelineEntry | undefined) => stageOf(e) === 'adding' && Date.now() - (e?.ku ?? 0) < CLAIM_MS;

// ---------------------------------------------------------------- needs review (a sub-status of On Clinket)
// The profile exists in Clinket, but Clinket's import held it for a person to check. It stays On Clinket;
// the note says why, and who is checking it: 'Needs review: why' or 'Needs review [who]: why'.
export const REVIEW_REASONS = ['Photos need a look', 'The AI was not sure enough to publish', 'Details need checking'];
const REVIEW_RE = /^Needs review(?: \[(.+?)\])?: ?([\s\S]*)$/;
export function reviewOf(e: PipelineEntry | undefined): { who?: string; why: string } | null {
  if (stageOf(e) !== 'live' || !e?.kn) return null;
  const m = REVIEW_RE.exec(e.kn);
  return m ? { who: m[1] || undefined, why: m[2].trim() } : null;
}
export const reviewNote = (why: string, who?: string) => `Needs review${who ? ` [${who.replace(/[[\]]/g, '')}]` : ''}: ${why.trim()}`.slice(0, 1000);

/** Put a business I've marked as needing review under my name, or take it over. */
export function takeReview(id: string) {
  const st = useStore.getState();
  const r = reviewOf(st.pipeline[id]);
  if (!r) return;
  if (r.who && r.who !== st.me && !confirm(`${r.who} is reviewing this one. Take it over?`)) return;
  const before = st.pipeline[id]?.kn ?? '';
  st.updateLead(id, { kn: reviewNote(r.why, st.me) }, 'Took the review');
  st.notify('It’s yours to review. Move it to On Clinket when it’s sorted.', () => useStore.getState().updateLead(id, { kn: before }));
}
/** The review is sorted: back to plain On Clinket. */
export function reviewDone(id: string, name: string) {
  const st = useStore.getState();
  const before = st.pipeline[id]?.kn ?? '';
  st.updateLead(id, { kn: '' }, 'Review done');
  st.notify(`${name} is on Clinket, review done.`, () => useStore.getState().updateLead(id, { kn: before }));
}

export const SKIP_REASONS = ['Closed or moved', 'Not a fit for Clinket', 'Contact details are wrong', 'Duplicate of another business'];

// ---------------------------------------------------------------- readiness
/** Can we make a login for this business with what we have? */
export const READY = 0; // unique email or unique mobile number
export const CHECK = 1; // only a landline, or an email/number shared with other businesses
export const MISSING = 2; // no email, no phone
export const READINESS = [
  { label: 'Ready', hint: 'Has an email or mobile number that no other business uses' },
  { label: 'Landline or shared', hint: 'Only a landline, or contact details shared with other businesses' },
  { label: 'No contact info', hint: 'No email and no phone, so there is nothing to sign in with' },
] as const;

export type SetupInfo = { readiness: Uint8Array; uniqueEmail: Uint8Array; uniqueMobile: Uint8Array };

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

// ---------------------------------------------------------------- details to copy
const HONORIFIC = /^(dr|mr|mrs|ms|miss|shri|smt|sri|prof|er|adv)\.?$/i;
export function splitName(full: string | null | undefined) {
  const parts = (full ?? '').replace(/\(.*?\)/g, ' ').split(/[\s,]+/).filter(Boolean);
  while (parts.length > 1 && HONORIFIC.test(parts[0])) parts.shift();
  if (!parts.length) return { first: '', last: '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

export type ProfileDetails = { business: string; email: string; phone: string; dial: string; country: 'ca' | 'in'; first: string; last: string };

export function profileDetails(d: Dataset, i: number, det?: LeadDetail | null): ProfileDetails {
  const info = setupInfo(d);
  const emails = det?.emails?.length ? det.emails : d.email[i] ? [d.email[i]] : [];
  const phones = det?.phones?.length ? det.phones : d.phone[i] ? [d.phone[i]] : [];
  // Prefer a mobile number: owners sign in with a text code.
  const phone = phones.find((p) => isMobileNumber(d, i, p)) ?? phones[0] ?? '';
  const { first, last } = splitName(det?.owner);
  return {
    business: d.name[i],
    email: (info.uniqueEmail[i] ? d.email[i] : emails[0] ?? '').toLowerCase(),
    phone: phoneKey(phone),
    dial: d.meta.country === 'IN' ? '+91' : '+1',
    country: d.meta.country === 'IN' ? 'in' : 'ca',
    first,
    last,
  };
}

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export async function exportProfilesCsv(d: Dataset, idx: number[], name: string, onProgress?: (p: number) => void) {
  const det = await loadDetails(d, idx.map((i) => d.id[i]), onProgress);
  const pipeline = useStore.getState().pipeline;
  const header = ['business', 'email', 'phone', 'dialling_code', 'country', 'first_name', 'last_name', 'city', 'category', 'website', 'logo_url', 'clinket_profile', 'clinket_id', 'lead_id'];
  const rows = [header.join(',')];
  for (const i of idx) {
    const f = profileDetails(d, i, det.get(d.id[i]));
    const e = pipeline[d.id[i]];
    rows.push([f.business, f.email, f.phone, f.dial, f.country, f.first, f.last, d.cities[d.city[i]] ?? '', d.cats[d.cat[i]].label, d.website[i], d.logo.get(i) ?? '', STAGE[stageOf(e)].label, e?.c ?? '', d.id[i]].map(esc).join(','));
  }
  download(`${name}.csv`, rows.join('\r\n'));
}

// ---------------------------------------------------------------- reaching out (outreach on businesses already on Clinket)
/** Someone is reaching out to them: they have an owner and the outreach isn't finished. */
export const reachingOut = (e: PipelineEntry | undefined) => !!e?.o && (e.s === 'queued' || e.s === 'contacted' || e.s === 'interested');

/** Take businesses for outreach: my name on them, status To contact. Returns how many. */
export function takeForOutreach(d: Dataset, list: number[]): number {
  const st = useStore.getState();
  const free = list.filter((i) => !reachingOut(st.pipeline[d.id[i]]) || st.pipeline[d.id[i]]?.o !== st.me);
  const theirs = free.filter((i) => reachingOut(st.pipeline[d.id[i]]));
  if (theirs.length && !confirm(`${theirs.length === 1 ? d.name[theirs[0]] + ' is' : theirs.length + ' of these are'} already being contacted by ${[...new Set(theirs.map((i) => st.pipeline[d.id[i]]?.o))].join(' and ')}. Take over?`)) return 0;
  if (!free.length) {
    st.notify('You’re already reaching out to these.');
    return 0;
  }
  const before = free.map((i) => ({ id: d.id[i], s: st.pipeline[d.id[i]]?.s ?? 'new', o: st.pipeline[d.id[i]]?.o ?? '' }));
  st.bulkUpdate(before.map((b) => b.id), { s: 'queued', o: st.me });
  st.notify(`${free.length === 1 ? d.name[free[0]] : free.length + ' businesses'} taken for outreach.`, () => {
    for (const b of before) useStore.getState().updateLead(b.id, { s: b.s, o: b.o });
  });
  return free.length;
}

/** A list for Claude Duet to research and write a first message for each business. */
export async function exportOutreachCsv(d: Dataset, idx: number[], name: string, onProgress?: (p: number) => void) {
  const det = await loadDetails(d, idx.map((i) => d.id[i]), onProgress);
  const pipeline = useStore.getState().pipeline;
  const header = ['lead_id', 'business', 'category', 'subcategory', 'area', 'city', 'website', 'instagram', 'facebook', 'email', 'phone', 'rating', 'reviews', 'hours', 'services', 'description', 'has_logo', 'has_work_photos', 'clinket_profile', 'outreach_status', 'outreach_owner'];
  const rows = [header.join(',')];
  for (const i of idx) {
    const x = det.get(d.id[i]);
    const e = pipeline[d.id[i]];
    rows.push(
      [
        d.id[i], d.name[i], d.cats[d.cat[i]].label, d.sub[i] >= 0 ? d.subs[d.sub[i]] : '', d.area[i] >= 0 ? d.areas[d.area[i]] : '', d.cities[d.city[i]] ?? '',
        d.website[i], x?.instagram ?? '', x?.facebook ?? '', d.email[i], d.phone[i],
        Number.isNaN(d.rating[i]) ? '' : d.rating[i].toFixed(1), d.reviews[i] >= 0 ? d.reviews[i] : '',
        x?.hours ?? '', (x?.services ?? []).join('; '), x?.desc ?? '',
        d.flags[i] & FLAG.logo ? 'yes' : 'no', d.flags[i] & FLAG.photos ? 'yes' : 'no',
        STAGE[stageOf(e)].label, e?.s ? STATUS_LABEL[e.s] : 'New', e?.o ?? '',
      ].map(esc).join(','),
    );
  }
  download(`${name}.csv`, rows.join('\r\n'));
}

// ---------------------------------------------------------------- actions (with an Undo toast)
/** The profile part of a lead, to put back on Undo (including whose list it was in). */
const snapshot = (e: PipelineEntry | undefined) => {
  const k = stageOf(e) === 'adding' && !claimActive(e) ? '' : ((normStage(e?.k) ?? '') as SetupStage | '');
  return { k, c: e?.c ?? '', kn: e?.kn ?? '', ...(k && e?.kb ? { kb: e.kb } : {}) };
};

/** The lists a business can be moved between. */
export type MoveTarget = 'mine' | 'todo' | 'created' | 'live' | 'review' | 'skip';
export const MOVE_LABEL: Record<MoveTarget, string> = { mine: 'My list', todo: 'To add', created: 'Unfinished', live: 'On Clinket', review: 'On Clinket, needs review', skip: 'Not adding' };

/** Move businesses to another list. Returns the ones that moved (none if cancelled). */
export function moveTo(d: Dataset, list: number[], to: MoveTarget): number[] {
  const st = useStore.getState();
  const entry = (i: number) => st.pipeline[d.id[i]];
  const listOf = (i: number) => {
    const e = entry(i);
    const s = stageOf(e);
    if (s === 'none' || (s === 'adding' && !claimActive(e))) return 'todo';
    if (s === 'live' && reviewOf(e)) return 'review';
    return s === 'adding' ? (e?.kb === st.me ? 'mine' : 'theirs') : s;
  };
  const moving = list.filter((i) => listOf(i) !== to);
  if (!moving.length) {
    st.notify(`Already in ${MOVE_LABEL[to]}.`);
    return [];
  }
  const one = moving.length === 1;
  const n = moving.length.toLocaleString();
  const theirs = moving.filter((i) => listOf(i) === 'theirs');
  if (theirs.length) {
    const who = [...new Set(theirs.map((i) => entry(i)?.kb ?? 'a teammate'))].join(' and ');
    const what = one ? `${d.name[moving[0]]} is` : `${theirs.length} of these ${theirs.length === 1 ? 'is' : 'are'}`;
    if (!confirm(`${what} in ${who}’s list right now. Move anyway?`)) return [];
  }
  let kn = '';
  if (to === 'skip') {
    const why = prompt(`Why aren’t we adding ${one ? d.name[moving[0]] : `these ${n} businesses`}?`, 'Not a fit for Clinket');
    if (why == null) return [];
    kn = why.trim();
  } else if (to === 'review') {
    const why = prompt(`Why does ${one ? d.name[moving[0]] : `each of these ${n}`} need a review? (Clinket’s import says why under Reasons.)`, REVIEW_REASONS[0]);
    if (why == null) return [];
    kn = reviewNote(why || REVIEW_REASONS[2]);
  } else if (to === 'live' && !one && moving.some((i) => listOf(i) !== 'review') && !confirm(`Mark ${n} businesses as added to Clinket?\n\nOnly do this if their profiles already exist in Clinket.`)) return [];
  const before = moving.map((i) => ({ id: d.id[i], patch: snapshot(entry(i)) }));
  st.bulkUpdate(before.map((b) => b.id), { k: to === 'mine' ? 'adding' : to === 'todo' ? '' : to === 'review' ? 'live' : to, kn });
  st.notify(`${one ? d.name[moving[0]] : `${n} businesses`} moved to ${MOVE_LABEL[to]}.`, () => {
    for (const b of before) useStore.getState().updateLead(b.id, b.patch);
  });
  return moving;
}

export function setStage(id: string, k: SetupStage | '', opts: { c?: string; kn?: string; toast?: string; next?: boolean } = {}) {
  const st = useStore.getState();
  const prev = st.pipeline[id];
  const before = snapshot(prev);
  st.updateLead(id, { k, ...(opts.c !== undefined ? { c: opts.c } : {}), kn: opts.kn ?? (k === 'skip' ? prev?.kn ?? '' : '') }, k === 'skip' && opts.kn ? opts.kn : undefined);
  if (opts.toast) st.notify(opts.toast, () => useStore.getState().updateLead(id, before), opts.next);
}

/** Next business to work on: first my own list (best score first), then the best-scoring lead
 * in the current filters that is ready and nobody is working on. */
export function nextProfile(skipIdx?: number | null): number | null {
  const { dataset: d, filtered, pipeline, me, scores } = useStore.getState();
  if (!d || !filtered) return null;
  let best = -1;
  for (const [id, e] of Object.entries(pipeline)) {
    if (!claimActive(e) || e.kb !== me) continue;
    const i = d.indexById.get(id);
    if (i == null || i === skipIdx) continue;
    if (best < 0 || (scores && scores.score[i] > scores.score[best])) best = i;
  }
  if (best >= 0) return best;
  const { readiness } = setupInfo(d);
  let fallback: number | null = null; // only a landline or shared contact details
  for (let k = 0; k < filtered.length; k++) {
    const i = filtered[k];
    if (i === skipIdx || readiness[i] === MISSING) continue;
    const e = pipeline[d.id[i]];
    const s = stageOf(e);
    if (s !== 'none' && (s !== 'adding' || claimActive(e))) continue;
    if (readiness[i] === READY) return i;
    fallback ??= i;
  }
  return fallback;
}

/** Claim the next profile for me and open it. */
export function startNextProfile(skipIdx?: number | null) {
  const st = useStore.getState();
  const i = nextProfile(skipIdx);
  if (i == null) {
    st.notify('Nothing left to add with these filters. Remove a filter or pick another city.');
    return;
  }
  setStage(st.dataset!.id[i], 'adding');
  st.set({ selected: i });
}

// ---------------------------------------------------------------- counts
export type StageCounts = Record<Stage, number> & { ready: number; check: number; missing: number };
export function countStages(d: Dataset, idx: ArrayLike<number>, pipeline: Pipeline): StageCounts {
  const { readiness } = setupInfo(d);
  const c: StageCounts = { none: 0, adding: 0, created: 0, live: 0, skip: 0, ready: 0, check: 0, missing: 0 };
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    const e = pipeline[d.id[i]];
    const s = stageOf(e) === 'adding' && !claimActive(e) ? 'none' : stageOf(e); // a hold that ran out is free again
    c[s]++;
    if (s === 'none') c[(['ready', 'check', 'missing'] as const)[readiness[i]]]++;
  }
  return c;
}

/**
 * Profiles made since `since` (ms), per person: a lead counts once, for whoever first
 * moved it to "unfinished" or "on Clinket", if it still is. Undone steps don't count.
 */
export function profilesBy(pipeline: Pipeline, since: number) {
  const by = new Map<string, { made: number; live: number }>();
  let total = 0;
  for (const e of Object.values(pipeline)) {
    const s = stageOf(e);
    if ((s !== 'created' && s !== 'live') || (e.ku ?? 0) < since) continue;
    const first = (e.h ?? []).find((h) => h.k === 'created' || h.k === 'live' || h.k === 'profile');
    if (!first || first.t < since) continue;
    const who = first.by ?? '?';
    const r = by.get(who) ?? { made: 0, live: 0 };
    r.made++;
    if (s === 'live') r.live++;
    by.set(who, r);
    total++;
  }
  return { by, total };
}

/** Who is adding what right now. */
export function activeClaims(d: Dataset, pipeline: Pipeline) {
  const out: { i: number; who: string; t: number }[] = [];
  for (const [id, e] of Object.entries(pipeline)) {
    if (!claimActive(e)) continue;
    const i = d.indexById.get(id);
    if (i != null) out.push({ i, who: e.kb ?? '?', t: e.ku ?? 0 });
  }
  return out.sort((a, b) => b.t - a.t);
}

export function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(t).toLocaleDateString();
}

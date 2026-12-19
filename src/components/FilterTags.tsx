import { Check, Plus, X } from 'lucide-react';
import type { Dataset } from '../lib/data';
import { activeFilterCount } from '../lib/filters';
import { TIER_LABEL, TIERS } from '../lib/scoring';
import { STAGE } from '../lib/setup';
import { STATUS_LABEL, useStore, type Filters } from '../lib/store';
import Menu from './Menu';

type Has = keyof Filters['has'];
const HAS_LABEL: Record<Has, string> = {
  email: 'Has email',
  phone: 'Has phone',
  mobile: 'Has mobile',
  website: 'Has website',
  noWebsite: 'No website',
  logo: 'Has logo',
  noLogo: 'No logo',
  photos: 'Has work photos',
  social: 'Has social media',
  rated: 'Rated 4.5★ or more',
  flagged: 'Possible duplicates',
};
const OPPOSITE: Partial<Record<Has, Has>> = { website: 'noWebsite', noWebsite: 'website', logo: 'noLogo', noLogo: 'logo' };
const SETUP_LABEL: Record<Filters['setups'][number], string> = {
  ready: 'Own email or mobile',
  check: 'Landline or shared contact',
  missing: 'No contact info',
  adding: STAGE.adding.label,
  created: STAGE.created.label,
  live: STAGE.live.label,
  skip: STAGE.skip.label,
};
const without = <T,>(a: T[], v: T) => a.filter((x) => x !== v);
const flip = <T,>(a: T[], v: T) => (a.includes(v) ? without(a, v) : [...a, v]);

type Tag = { key: string; label: string; off: Partial<Filters> };

/** Every filter that is on, wherever it was set, with the change that removes it. */
function tagsOf(d: Dataset, f: Filters): Tag[] {
  const t: Tag[] = [];
  if (f.q) t.push({ key: 'q', label: `“${f.q}”`, off: { q: '' } });
  // one city or category already shows in its picker: tags are for telling several apart
  if (f.cities.length > 1) for (const v of f.cities) t.push({ key: `y${v}`, label: d.cities[v], off: { cities: without(f.cities, v) } });
  for (const v of f.regions) t.push({ key: `r${v}`, label: d.regions[v], off: { regions: without(f.regions, v) } });
  if (f.cats.length > 1) for (const v of f.cats) t.push({ key: `c${v}`, label: d.cats[v].label, off: { cats: without(f.cats, v) } });
  if (f.focusOnly) t.push({ key: 'focus', label: 'Focus categories', off: { focusOnly: false } });
  for (const v of f.tiers) t.push({ key: `t${v}`, label: `${TIER_LABEL[TIERS[v]]} leads`, off: { tiers: without(f.tiers, v) } });
  for (const k of Object.keys(f.has) as Has[]) if (f.has[k]) t.push({ key: k, label: HAS_LABEL[k], off: { has: { ...f.has, [k]: undefined } } });
  if (f.hideFlagged) t.push({ key: 'dup', label: 'No possible duplicates', off: { hideFlagged: false } });
  for (const v of f.setups) t.push({ key: `s${v}`, label: SETUP_LABEL[v], off: { setups: without(f.setups, v) } });
  for (const v of f.statuses) t.push({ key: `st${v}`, label: `Outreach: ${STATUS_LABEL[v]}`, off: { statuses: without(f.statuses, v) } });
  if (f.owner) t.push({ key: 'owner', label: f.owner === '__me' ? 'Assigned to me' : f.owner === '__none' ? 'Assigned to nobody' : `Assigned to ${f.owner}`, off: { owner: '' } });
  if (f.near) t.push({ key: 'near', label: `Within ${f.near.km} km of ${f.near.label}`, off: { near: null } });
  if (f.bbox) t.push({ key: 'bbox', label: 'Picked map area', off: { bbox: null } });
  return t;
}

/** The active filters as removable tags, plus a menu to add more. */
export default function FilterTags() {
  const d = useStore((s) => s.dataset)!;
  const f = useStore((s) => s.filters);
  const set = useStore((s) => s.set);
  const resetFilters = useStore((s) => s.resetFilters);
  // changing a quick list by hand means it's no longer that quick list
  const change = (p: Partial<Filters>) => set({ filters: { ...f, ...p }, activeList: null });
  const tags = tagsOf(d, f);

  const item = (label: string, on: boolean, p: Partial<Filters>) => (
    <button key={label} role="menuitemcheckbox" aria-checked={on} className={on ? 'on' : ''} onClick={() => change(p)}>
      <span className="tick">{on && <Check size={13} />}</span>
      {label}
    </button>
  );
  const has = (k: Has) => {
    const other = OPPOSITE[k];
    return item(HAS_LABEL[k], !!f.has[k], { has: { ...f.has, ...(other ? { [other]: undefined } : {}), [k]: !f.has[k] || undefined } });
  };
  const setup = (k: Filters['setups'][number]) => item(SETUP_LABEL[k], f.setups.includes(k), { setups: flip(f.setups, k) });

  return (
    <div className="ftags">
      {tags.map((t) => (
        <button key={t.key} className="ftag" title="Remove this filter" onClick={() => change(t.off)}>
          {t.label} <X size={12} />
        </button>
      ))}
      <Menu
        className="ftag add"
        width={500}
        label={
          <>
            <Plus size={13} /> Add filter
          </>
        }
      >
        {() => (
          <span className="fmenu">
            <span>
              <b>Contact</b>
              {setup('ready')}
              {setup('check')}
              {has('email')}
              {has('phone')}
              {has('mobile')}
            </span>
            <span>
              <b>Online</b>
              {has('website')}
              {has('noWebsite')}
              {has('logo')}
              {has('noLogo')}
              {has('photos')}
              {has('social')}
            </span>
            <span>
              <b>Quality</b>
              {TIERS.map((t, i) => item(`${TIER_LABEL[t]} leads`, f.tiers.includes(i), { tiers: flip(f.tiers, i) }))}
              {has('rated')}
              {item('Focus categories', f.focusOnly, { focusOnly: !f.focusOnly })}
              {item('No possible duplicates', f.hideFlagged, { hideFlagged: !f.hideFlagged, has: { ...f.has, flagged: undefined } })}
            </span>
          </span>
        )}
      </Menu>
      {activeFilterCount(f) > 1 && (
        <button className="link-btn" onClick={resetFilters}>
          Clear all
        </button>
      )}
    </div>
  );
}

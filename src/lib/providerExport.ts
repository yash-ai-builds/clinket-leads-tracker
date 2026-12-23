// Writes businesses as one file in Clinket's provider import format (schema 2.0), ready to upload in the
// admin site's Provider import. Only what our data actually has goes in: anything we don't know is null
// or an empty list, as the format asks. Businesses with no email and no phone are left out, because the
// importer skips them anyway.
import { FLAG, loadDetails, type Dataset, type LeadDetail } from './data';
import { download } from './export';
import { setupInfo, MISSING } from './setup';

const SOURCE_TYPES = new Set([
  'business_website', 'google_business_profile', 'facebook', 'instagram', 'linkedin', 'yelp', 'yellow_pages', 'bbb',
  'industry_directory', 'government_registry', 'licensing_body', 'marketplace_listing', 'news', 'other',
]);
const RATING_SOURCES = new Set(['google', 'yelp', 'facebook', 'bbb', 'homestars', 'other']);

const url = (u: string | null | undefined, max = 500) => {
  const s = (u ?? '').trim();
  if (!s || /\s/.test(s) || s.length > max) return null;
  const full = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(full) ? full : null;
};
const https = (u: string | null | undefined) => (u && /^https:\/\/\S+$/.test(u) && u.length <= 1000 ? u : null);
const cut = (s: string | null | undefined, max: number) => (s ? s.trim().slice(0, max) || null : null);

/** +1XXXXXXXXXX (or +91…) when the number is a plain national one; otherwise as published. */
function e164(n: string, country: string) {
  const dg = n.replace(/\D/g, '');
  if (country === 'CA' && dg.length === 10) return '+1' + dg;
  if (country === 'CA' && dg.length === 11 && dg[0] === '1') return '+' + dg;
  if (country === 'IN' && dg.length === 10) return '+91' + dg;
  return n.slice(0, 30);
}

function splitOwner(full: string | null) {
  const parts = (full ?? '').trim().split(/\s+/).filter(Boolean);
  // only split a plain "First Last"; anything else stays as the full name
  if (parts.length === 2 && parts.every((p) => /^[\p{L}'-]+$/u.test(p))) return { firstName: parts[0], lastName: parts[1] };
  return { firstName: null, lastName: null };
}

function provider(d: Dataset, i: number, det: LeadDetail | undefined) {
  const country = d.meta.country;
  const info = setupInfo(d);
  const city = d.cities[d.city[i]] ?? '';
  const province = country === 'CA' ? 'ON' : (d.regions[d.region[i]] ?? null);
  const website = url(d.website[i]);
  const scrapedAt = det?.scrapedAt || d.meta.generatedAt;
  const notes: string[] = [];

  const sources = (det?.sources ?? [])
    .map((s) => ({ url: url(s.u, 1000), type: SOURCE_TYPES.has(s.t) ? s.t : 'other' }))
    .filter((s): s is { url: string; type: string } => !!s.url)
    .slice(0, 30)
    .map((s) => ({ ...s, scrapedAt, providedFields: ['business', 'contacts', 'addresses', 'categories'] }));
  // the logo and work photos come from the business's own site
  const fromSite = ['social', ...(d.logo.has(i) || det?.photos?.length ? ['media'] : [])];
  const own = website ? sources.find((s) => s.url === website) : undefined;
  if (own) own.providedFields = [...new Set([...own.providedFields, ...fromSite])];
  else if (website) sources.push({ url: website, type: 'business_website', scrapedAt, providedFields: fromSite });
  // with one listing we know where the contact details came from
  const listings = sources.filter((s) => s.type !== 'business_website');
  const contactSource = listings.length === 1 ? listings[0].url.slice(0, 500) : null;

  const emails = (det?.emails?.length ? det.emails : d.email[i] ? [d.email[i]] : []).filter((e) => e.length >= 6).slice(0, 5);
  const phones = (det?.phones?.length ? det.phones : d.phone[i] ? [d.phone[i]] : []).slice(0, 5);
  if (emails.length && !info.uniqueEmail[i]) notes.push('Our data lists this email for another business too: check it is theirs before it is used to sign in.');
  if (d.flags[i] & FLAG.sharedPhone) notes.push('Our data lists this phone number for other businesses too.');
  if (d.flags[i] & FLAG.dup) notes.push('Our data may list this business twice.');

  const owner = cut(det?.owner, 200);
  const services = (det?.services?.length ? det.services : [d.cats[d.cat[i]].label])
    .map((s) => s.trim())
    .filter((s, k, a) => s.length >= 2 && a.indexOf(s) === k)
    .slice(0, 200)
    .map((name) => ({
      name: name.slice(0, 150),
      description: null,
      category: null,
      price: { type: 'on_request', amount: null, minAmount: null, maxAmount: null, hourlyRate: null, minimumHours: null, minimumCharge: null, currency: country === 'CA' ? 'CAD' : 'INR', taxIncluded: null, priceText: null, notes: null },
      visitFee: null,
      travelFee: null,
      duration: null,
      // where the work is done is left to Clinket's importer, which decides it from the trade
      deliveredAt: { businessLocation: null, customerLocation: null },
      serviceAreaNames: [],
      imageUrls: [],
    }));
  const photos = (det?.photos ?? []).map((p) => https(p.u)).filter((u): u is string => !!u);
  const exact = d.geoP[i] === 0 && !Number.isNaN(d.lat[i]);

  return {
    scrapedAt,
    sources,
    business: {
      name: d.name[i].slice(0, 150),
      legalName: null,
      brandName: null,
      description: cut(det?.desc, 2000),
      foundedYear: null,
      yearsInBusiness: null,
      employeeCount: null,
      friendlyNameSuggestions: [],
      operatingStatus: 'unknown',
    },
    contacts: {
      owner: { ...splitOwner(owner), fullName: owner, role: cut(det?.ownerRole, 100), emails: [], phones: [] },
      business: {
        emails: emails.map((address, k) => ({ address, purpose: k ? 'other' : 'main', sourceUrl: contactSource })),
        // we don't know which numbers take texts, so the line type stays "unknown"
        phones: phones.map((number, k) => ({ number: e164(number, country), extension: null, lineType: 'unknown', purpose: k ? 'other' : 'main', sourceUrl: contactSource })),
      },
    },
    social: { website, facebook: url(det?.facebook), instagram: url(det?.instagram), youtube: null, linkedin: null, twitter: null, other: [] },
    addresses: [
      {
        label: null,
        // the street comes from the business's own directory listing, where it shows it publicly
        street: cut(det?.street, 200),
        unit: null,
        city,
        province,
        postalCode: cut(d.postal[i], 20),
        countryCode: country,
        latitude: exact ? d.lat[i] : null,
        longitude: exact ? d.lng[i] : null,
        isPrimary: true,
        publiclyListed: !!det?.street,
        kind: 'unknown',
      },
    ],
    serviceAreas: [{ name: city, province, countryCode: country, radiusKm: null, isPrimary: true }],
    categories: [{ category: d.cats[d.cat[i]].label, subcategory: d.sub[i] >= 0 ? (d.subs[d.sub[i]] ?? null) : null, clinketCategoryId: null, clinketSubcategoryId: null, isPrimary: true }],
    services,
    // Clinket's importer reads the hours text itself, so it is passed on as written
    availability: { timezone: country === 'CA' ? 'America/Toronto' : 'Asia/Kolkata', openTwentyFourSeven: false, byAppointmentOnly: false, schedule: [], hoursText: cut(det?.hours, 500), notes: null },
    offers: [],
    portfolio: [],
    media: { logoUrl: https(d.logo.get(i)), galleryImageUrls: photos.slice(0, 40) },
    licenses: [],
    faqs: [],
    externalRating: Number.isNaN(d.rating[i])
      ? null
      : { source: RATING_SOURCES.has(det?.ratingSource ?? '') ? det!.ratingSource : 'other', rating: d.rating[i], reviewCount: d.reviews[i] >= 0 ? d.reviews[i] : null },
    dataQuality: { phoneVerified: null, emailVerified: null, conflicts: [], possibleDuplicateOf: [], completenessScore: null, notes: notes.length ? notes.join(' ') : null },
  };
}

/** Download the businesses as a Clinket provider import file. Returns how many went in and how many were left out. */
export async function exportProviderImport(d: Dataset, idx: number[], name: string, onProgress?: (p: number) => void) {
  const info = setupInfo(d);
  const keep = idx.filter((i) => info.readiness[i] !== MISSING).slice(0, 5000);
  if (!keep.length) return { count: 0, left: idx.length };
  const det = await loadDetails(d, keep.map((i) => d.id[i]), onProgress);
  const now = new Date().toISOString();
  const stamp = now.slice(0, 16).replace(/[-:T]/g, '');
  const file = {
    schemaVersion: '2.0',
    batch: {
      batchId: `leads-${d.meta.id}-${stamp}`,
      generatedAt: now,
      generator: { name: 'clinket-leads-tracker', version: '1' },
      countryCode: d.meta.country,
      notes: `${keep.length} businesses exported from the leads tracker.`,
    },
    providers: keep.map((i) => provider(d, i, det.get(d.id[i]))),
  };
  download(`${name}.json`, JSON.stringify(file, null, 2), 'application/json');
  return { count: keep.length, left: idx.length - keep.length };
}

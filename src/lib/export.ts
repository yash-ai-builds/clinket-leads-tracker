import { GEO_PRECISION, loadDetails, type Dataset } from './data';
import { TIERS } from './scoring';
import { STATUS_LABEL, statusOf, type Pipeline } from './store';

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function download(filename: string, content: string, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([type.startsWith('text/csv') ? '﻿' + content : content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function exportLeadsCsv(
  d: Dataset,
  idx: ArrayLike<number>,
  scores: { score: Uint8Array; tier: Uint8Array },
  pipeline: Pipeline,
  name: string,
  onProgress?: (p: number) => void,
) {
  const list = Array.from(idx);
  const ids = list.map((i) => d.id[i]);
  const det = await loadDetails(d, ids, onProgress);
  const header = [
    'Score', 'Tier', 'Business', 'Category', 'Subcategory', 'City', 'Locality', 'Region', 'Postal code', 'Street address',
    'Phone', 'Other phones', 'Email', 'Other emails', 'Website', 'Facebook', 'Instagram', 'Owner',
    'Rating', 'Reviews', 'Status', 'Assigned to', 'Follow-up', 'Notes', 'Latitude', 'Longitude', 'Location precision', 'Source', 'Lead ID',
  ];
  const rows = [header.map(esc).join(',')];
  for (const i of list) {
    const x = det.get(d.id[i]);
    const p = pipeline[d.id[i]];
    rows.push(
      [
        scores.score[i],
        TIERS[scores.tier[i]],
        d.name[i],
        d.cats[d.cat[i]].label,
        d.sub[i] >= 0 ? d.subs[d.sub[i]] : '',
        d.city[i] >= 0 ? d.cities[d.city[i]] : '',
        d.area[i] >= 0 ? d.areas[d.area[i]] : '',
        d.regions[d.region[i]],
        d.postal[i],
        x?.street ?? '',
        d.phone[i],
        (x?.phones ?? []).slice(1).join(' | '),
        d.email[i],
        (x?.emails ?? []).slice(1).join(' | '),
        d.website[i],
        x?.facebook ?? '',
        x?.instagram ?? '',
        x?.owner ?? '',
        Number.isNaN(d.rating[i]) ? '' : d.rating[i],
        d.reviews[i] >= 0 ? d.reviews[i] : '',
        STATUS_LABEL[statusOf(pipeline, d.id[i])],
        p?.o ?? '',
        p?.f ?? '',
        p?.n ?? '',
        Number.isNaN(d.lat[i]) ? '' : d.lat[i],
        Number.isNaN(d.lng[i]) ? '' : d.lng[i],
        GEO_PRECISION[d.geoP[i]],
        x?.sources?.[0]?.u ?? '',
        d.id[i],
      ]
        .map(esc)
        .join(','),
    );
  }
  download(`${name}.csv`, rows.join('\r\n'));
}

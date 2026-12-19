import { useState } from 'react';
import type { LeadDetail } from '../lib/data';

type Photo = NonNullable<LeadDetail['photos']>[number];

/** Wix serves a small version on request; other sites only have the one we were given. */
const thumb = (u: string) => (/^https:\/\/static\.wixstatic\.com\/media\/[^/]+$/.test(u) ? `${u}/v1/fill/w_360,h_270,al_c,q_80/photo.jpg` : u);

/** Photos of the business's own work, grouped by service. */
export default function WorkPhotos({ photos }: { photos: Photo[] }) {
  const [broken, setBroken] = useState<string[]>([]);
  const groups = new Map<string, Photo[]>();
  for (const p of photos) if (!broken.includes(p.u)) groups.set(p.s, [...(groups.get(p.s) ?? []), p]);
  if (!groups.size) return null;
  // biggest service first, unsorted ones last
  const list = [...groups].sort((a, b) => Number(a[0] === 'General') - Number(b[0] === 'General') || b[1].length - a[1].length);
  return (
    <section className="sec">
      <h4>Photos of their work</h4>
      <p className="tiny">From their website. Click one to open it full size, then right-click to save. Get the owner’s OK before using it on Clinket.</p>
      {list.map(([service, ps]) => (
        <div key={service} className="wp-g">
          <b>
            {service} <span>{ps.length}</span>
          </b>
          <div className="wp">
            {ps.map((p) => (
              <a key={p.u} href={p.u} target="_blank" rel="noopener noreferrer" title={p.c || service}>
                <img src={thumb(p.u)} alt={p.c || service} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken((b) => [...b, p.u])} />
              </a>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

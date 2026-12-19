import { useState } from 'react';
import { useStore } from '../lib/store';

const initials = (name: string) =>
  name
    .replace(/[^\p{L}\p{N}\s&]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !/^(the|and|&|of|inc|ltd|llc|pvt)$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

/** The business's logo if we have one, otherwise its initials. */
export default function BizLogo({ i, size = 36 }: { i: number; size?: number }) {
  const d = useStore((s) => s.dataset)!;
  const url = d.logo.get(i);
  const [broken, setBroken] = useState<string | null>(null);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.36) };
  if (url && broken !== url)
    return (
      <span className={`blogo img ${d.logoDark.has(i) ? 'dark' : ''}`} style={style}>
        <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(url)} />
      </span>
    );
  return (
    <span className="blogo" style={style} aria-hidden>
      {initials(d.name[i])}
    </span>
  );
}

import { useMemo, useRef, useState } from 'react';
import { Building2, Hash, LocateFixed, MapPin, Store } from 'lucide-react';
import { buildPlaces, searchPlaces, type Place } from '../lib/geo';
import { useStore } from '../lib/store';
import type { Dataset } from '../lib/data';

const cache = new WeakMap<Dataset, Place[]>();
const placesOf = (d: Dataset) => {
  if (!cache.has(d)) cache.set(d, buildPlaces(d));
  return cache.get(d)!;
};

const ICON = { area: MapPin, city: Building2, postal: Hash, lead: Store };

/** Search box for a neighbourhood, city, postal code or business, plus "use my location". */
export default function PlacePicker({ onPick, placeholder, autoFocus }: { onPick: (p: { lat: number; lng: number; label: string }) => void; placeholder?: string; autoFocus?: boolean }) {
  const d = useStore((s) => s.dataset)!;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [k, setK] = useState(0);
  const [locating, setLocating] = useState<string | null>(null);
  const inp = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchPlaces(d, placesOf(d), q), [d, q]);

  const choose = (p: Place) => {
    onPick({ lat: p.lat, lng: p.lng, label: p.kind === 'postal' || p.kind === 'area' ? `${p.label}, ${p.sub}` : p.label });
    setQ('');
    setOpen(false);
    inp.current?.blur();
  };

  const locate = () => {
    if (!navigator.geolocation) return setLocating('Location not available in this browser');
    setLocating('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(null);
        onPick({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'My location' });
      },
      (err) => setLocating(err.code === 1 ? 'Location permission was blocked' : 'Could not get your location'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="place-picker">
      <div className="search">
        <MapPin size={15} />
        <input
          ref={inp}
          autoFocus={autoFocus}
          value={q}
          placeholder={placeholder ?? (d.meta.country === 'CA' ? 'Neighbourhood, city or postal code (M5V)…' : 'Area, city or pincode…')}
          onChange={(e) => (setQ(e.target.value), setOpen(true), setK(0))}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setK((x) => Math.min(results.length - 1, x + 1)));
            if (e.key === 'ArrowUp') (e.preventDefault(), setK((x) => Math.max(0, x - 1)));
            if (e.key === 'Enter' && results[k]) choose(results[k]);
            if (e.key === 'Escape') setOpen(false);
          }}
        />
        {open && results.length > 0 && (
          <ul className="pp-menu">
            {results.map((p, j) => {
              const I = ICON[p.kind];
              return (
                <li key={p.kind + p.label + p.sub + j} className={j === k ? 'on' : ''} onMouseDown={() => choose(p)} onMouseEnter={() => setK(j)}>
                  <I size={14} />
                  <span className="lbl">{p.label}</span>
                  <span className="c">{p.kind === 'lead' ? p.sub : `${p.sub} · ${p.n.toLocaleString()} leads`}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <button className="btn" onClick={locate} title="Use this device's location">
        <LocateFixed size={15} /> {locating ?? 'Use my location'}
      </button>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Copy, ExternalLink, Globe, LocateFixed, Mail, MapPin, MessageCircle, Phone, Plus, Star, X } from 'lucide-react';
import { FLAG, GEO_PRECISION, loadDetail, type LeadDetail } from '../lib/data';
import { hasPreciseLocation } from '../lib/geo';
import { dateIn, niceDate, OUTCOMES, STAGES, stageIndex } from '../lib/outcomes';
import { explainScore, TIER_COLOR, TIER_HINT, TIER_LABEL, TIERS } from '../lib/scoring';
import { STAGE } from '../lib/setup';
import { getTemplate, STATUS_COLOR, STATUS_LABEL, useStore } from '../lib/store';
import ProfileCard from './ProfileCard';
import BizLogo from './BizLogo';
import WorkPhotos from './WorkPhotos';

export default function LeadDrawer() {
  const i = useStore((s) => s.selected);
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const scoring = useStore((s) => s.scoring)!;
  const pipeline = useStore((s) => s.pipeline);
  const team = useStore((s) => s.team);
  const me = useStore((s) => s.me);
  const set = useStore((s) => s.set);
  const updateLead = useStore((s) => s.updateLead);
  const [det, setDet] = useState<LeadDetail | null>(null);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    setDet(null);
    setNote('');
    setSaved(null);
    if (i == null) return;
    let ok = true;
    loadDetail(d, d.id[i]).then((x) => ok && setDet(x));
    return () => {
      ok = false;
    };
  }, [i, d]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && set({ selected: null });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [set]);

  const why = useMemo(() => (i != null ? explainScore(d, scoring, i) : null), [d, scoring, i]);
  // next lead in *my* list (highest score "to contact"), for one-click flow
  const next = useMemo(() => {
    let best = -1;
    for (const [id, e] of Object.entries(pipeline)) {
      if (e.o !== me || e.s !== 'queued') continue;
      const k = d.indexById.get(id);
      if (k == null || k === i) continue;
      if (best < 0 || scores.score[k] > scores.score[best]) best = k;
    }
    return best >= 0 ? best : null;
  }, [pipeline, me, d, scores, i]);

  if (i == null || !why) return null;
  const id = d.id[i];
  const e = pipeline[id];
  const st = e?.s ?? 'new';
  const tier = TIERS[scores.tier[i]];
  const city = d.cities[d.city[i]] ?? '';
  const area = d.area[i] >= 0 ? d.areas[d.area[i]] : '';
  const fl = d.flags[i];
  const country = d.meta.country;
  const address = [det?.street, area, city, d.postal[i]].filter(Boolean).join(', ');
  const gmaps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${d.name[i]} ${address || city}`)}`;
  const message = getTemplate(d.meta.id, country)
    .replaceAll('{name}', d.name[i])
    .replaceAll('{category}', d.cats[d.cat[i]].label.toLowerCase())
    .replaceAll('{city}', city)
    .replaceAll('{area}', area || city)
    .replaceAll('{me}', me);

  const copy = (text: string, label: string) =>
    navigator.clipboard.writeText(text).then(() => {
      setCopied(label);
      setTimeout(() => setCopied(null), 1500);
    });
  const phones = det?.phones?.length ? det.phones : d.phone[i] ? [d.phone[i]] : [];
  const emails = det?.emails?.length ? det.emails : d.email[i] ? [d.email[i]] : [];
  const phone = phones[0];
  const isMobile = (ph: string) => (country === 'IN' ? /^[6-9]\d{9}$/.test(ph.replace(/\D/g, '').slice(-10)) : (fl & FLAG.mobile) !== 0);
  const waLink = (ph: string) => {
    const dg = ph.replace(/\D/g, '');
    const num = country === 'IN' ? (dg.length === 10 ? '91' + dg : dg) : dg.length === 10 ? '1' + dg : dg;
    return `https://wa.me/${num}?text=${encodeURIComponent(message)}`;
  };
  const mail = emails[0];
  const web = d.website[i] ? (/^https?:/.test(d.website[i]) ? d.website[i] : 'https://' + d.website[i]) : null;
  const stage = stageIndex(st);

  const logOutcome = (o: (typeof OUTCOMES)[number]) => {
    updateLead(id, { s: o.status, f: o.followDays ? dateIn(o.followDays) : '', o: e?.o || me, ...(note.trim() ? { n: note.trim() } : {}) }, note.trim() || o.label);
    setNote('');
    setSaved(o.label);
  };

  return (
    <>
      <div className="drawer-back" onClick={() => set({ selected: null })} />
      <aside className="drawer" aria-label="Lead details">
        <button className="ghost close" onClick={() => set({ selected: null })} aria-label="Close">
          <X size={18} />
        </button>
        <div className="drawer-h">
          <div className="drawer-title">
            <BizLogo i={i} size={44} />
            <h2>{d.name[i]}</h2>
          </div>
          <div className="muted" style={{ fontSize: 13 }}>
            {d.cats[d.cat[i]].label} · {area ? `${area}, ` : ''}
            {city}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
            <span className="tier-pill" style={{ background: TIER_COLOR[tier] }}>
              {scores.score[i]}
            </span>
            <span style={{ fontSize: 13 }}>
              <b>{TIER_LABEL[tier]} lead</b> <span className="muted">· {TIER_HINT[tier].toLowerCase()}</span>
            </span>
            {!Number.isNaN(d.rating[i]) && (
              <span className="status-pill">
                <Star size={12} style={{ color: '#f2a600' }} /> {d.rating[i].toFixed(1)}
              </span>
            )}
          </div>
          {['not_interested', 'bad_data'].includes(st) ? (
            <div style={{ marginTop: 12 }}>
              <span className="status-pill">
                <span className="dot" style={{ background: STATUS_COLOR[st] }} /> {STATUS_LABEL[st]}
              </span>
            </div>
          ) : (
            <div className="stepper">
              {STAGES.map((s, k) => (
                <div key={s.status} className={`st ${k <= stage ? 'done' : ''}`}>
                  <div className="bar" />
                  {s.label}
                </div>
              ))}
            </div>
          )}
          {st === 'new' && (
            <button className="btn sm" style={{ marginTop: 12 }} onClick={() => updateLead(id, { s: 'queued', o: me })}>
              <Plus size={13} /> Add to my list
            </button>
          )}
          {fl & (FLAG.dup | FLAG.sharedPhone) ? (
            <div className="note" style={{ marginTop: 12 }}>
              ⚠ {fl & FLAG.dup ? 'This might be listed twice. ' : ''}
              {fl & FLAG.sharedPhone ? 'This phone number is also listed for other businesses.' : ''} Check before calling.
            </div>
          ) : null}
        </div>

        <div className="drawer-b">
          <ProfileCard i={i} det={det} />
          {det?.photos && <WorkPhotos key={id} photos={det.photos} />}
          <section className="sec">
            <h4>1 · Reach out</h4>
            <div className="big-actions">
              {phone ? (
                <a className="btn primary" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>
                  <Phone size={18} /> Call
                  <small>{phone}</small>
                </a>
              ) : (
                <button className="btn" disabled>
                  <Phone size={18} /> Call
                  <small>no number</small>
                </button>
              )}
              {phone && isMobile(phone) ? (
                <a className="btn" href={waLink(phone)} target="_blank" rel="noreferrer">
                  <MessageCircle size={18} /> WhatsApp
                  <small>message ready</small>
                </a>
              ) : (
                <button className="btn" onClick={() => copy(message, 'msg')}>
                  <Copy size={18} /> {copied === 'msg' ? 'Copied!' : 'Copy intro'}
                  <small>for text / DM</small>
                </button>
              )}
              {mail ? (
                <a className="btn" href={`mailto:${mail}?subject=${encodeURIComponent('Clinket for ' + d.name[i])}&body=${encodeURIComponent(message)}`}>
                  <Mail size={18} /> Email
                  <small>{mail}</small>
                </a>
              ) : web ? (
                <a className="btn" href={web} target="_blank" rel="noreferrer">
                  <Globe size={18} /> Website
                  <small>find a contact form</small>
                </a>
              ) : (
                <a className="btn" href={gmaps} target="_blank" rel="noreferrer">
                  <ExternalLink size={18} /> Google
                  <small>look them up</small>
                </a>
              )}
            </div>
          </section>

          <section className="sec">
            <h4>2 · What happened?</h4>
            {saved ? (
              <div className="note" style={{ background: 'var(--good-soft)', borderColor: '#bfe9c8', color: 'var(--good-text)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span>
                  ✓ Saved: <b>{saved}</b>
                  {e?.f ? ` · reminder ${niceDate(e.f)}` : ''}
                </span>
                <span style={{ display: 'flex', gap: 6 }}>
                  <button className="btn sm" onClick={() => setSaved(null)}>
                    Change
                  </button>
                  {next != null && (
                    <button className="btn sm primary" onClick={() => set({ selected: next })}>
                      Next lead <ArrowRight size={13} />
                    </button>
                  )}
                </span>
              </div>
            ) : (
              <>
                <div className="outcomes">
                  {OUTCOMES.map((o) => (
                    <button key={o.id} className="outcome" onClick={() => logOutcome(o)} title={o.hint}>
                      <span style={{ fontSize: 18 }} aria-hidden>
                        {o.emoji}
                      </span>
                      {o.label}
                      <small>{o.hint}</small>
                    </button>
                  ))}
                </div>
                <textarea
                  className="inp"
                  style={{ marginTop: 10, minHeight: 54 }}
                  value={note}
                  placeholder="Add a note first if you like (e.g. spoke to owner, call after 5pm)"
                  onChange={(ev) => setNote(ev.target.value)}
                />
              </>
            )}
            <div className="form-row" style={{ marginTop: 10 }}>
              <div>
                <label>Owner</label>
                <select className="inp" value={e?.o ?? ''} onChange={(ev) => updateLead(id, { o: ev.target.value })}>
                  <option value="">Nobody yet</option>
                  {team.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label>Reminder date</label>
                <input className="inp" type="date" value={e?.f ?? ''} onChange={(ev) => updateLead(id, { f: ev.target.value })} />
              </div>
            </div>
            {e?.h && e.h.length > 0 && (
              <ul className="history">
                {[...e.h].reverse().slice(0, 5).map((h, k) => (
                  <li key={k}>
                    <span className="tiny">
                      {new Date(h.t).toLocaleDateString()} · {h.by}
                    </span>
                    <div>
                      {h.note && h.note !== STATUS_LABEL[h.s!] ? h.note : h.s ? STATUS_LABEL[h.s] : h.k ? `Clinket: ${h.k === 'none' ? 'not on Clinket' : STAGE[h.k === 'profile' ? 'created' : h.k].label}` : h.o ? `Assigned to ${h.o}` : ''}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <details className="more">
            <summary>Intro message</summary>
            <div>
              <div className="msg">{message}</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
                <button className="btn sm" onClick={() => copy(message, 'msg2')}>
                  <Copy size={13} /> {copied === 'msg2' ? 'Copied' : 'Copy'}
                </button>
                <span className="tiny">Change it in Settings → Outreach.</span>
              </div>
            </div>
          </details>

          <details className="more">
            <summary>All contact details & location</summary>
            <div>
              <div className="contact-list">
                {phones.map((p) => (
                  <div className="ci" key={p}>
                    <Phone size={14} /> <span className="num">{p}</span>
                    <span className="acts">
                      <button className="btn sm" onClick={() => copy(p, p)}>
                        {copied === p ? 'Copied' : <Copy size={12} />}
                      </button>
                    </span>
                  </div>
                ))}
                {emails.map((m) => (
                  <div className="ci" key={m}>
                    <Mail size={14} /> <a href={`mailto:${m}`}>{m}</a>
                  </div>
                ))}
                {web && (
                  <div className="ci">
                    <Globe size={14} />
                    <a href={web} target="_blank" rel="noreferrer">
                      {d.website[i].replace(/^https?:\/\/(www\.)?/, '').slice(0, 50)}
                    </a>
                  </div>
                )}
                {det?.facebook && (
                  <div className="ci">
                    <ExternalLink size={14} />
                    <a href={det.facebook} target="_blank" rel="noreferrer">
                      Facebook page
                    </a>
                  </div>
                )}
                {det?.instagram && (
                  <div className="ci">
                    <ExternalLink size={14} />
                    <a href={det.instagram} target="_blank" rel="noreferrer">
                      Instagram
                    </a>
                  </div>
                )}
              </div>
              <dl className="kv" style={{ marginTop: 12 }}>
                <dt>Address</dt>
                <dd>{address || '—'}</dd>
                {det?.owner && (
                  <>
                    <dt>Owner</dt>
                    <dd>{det.owner}</dd>
                  </>
                )}
                {det?.hours && (
                  <>
                    <dt>Hours</dt>
                    <dd>{det.hours}</dd>
                  </>
                )}
                {det && det.services.length > 0 && (
                  <>
                    <dt>Services</dt>
                    <dd>{det.services.slice(0, 8).join(' · ')}</dd>
                  </>
                )}
                {det?.desc && (
                  <>
                    <dt>About</dt>
                    <dd>{det.desc}</dd>
                  </>
                )}
                <dt>Map accuracy</dt>
                <dd>{GEO_PRECISION[d.geoP[i]]}</dd>
              </dl>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                {!Number.isNaN(d.lat[i]) && (
                  <button className="btn sm" onClick={() => set({ view: 'map', mapFocus: { lat: d.lat[i], lng: d.lng[i] }, selected: null })}>
                    <MapPin size={13} /> Show on map
                  </button>
                )}
                {hasPreciseLocation(d, i) && (
                  <button
                    className="btn sm"
                    onClick={() =>
                      set({ view: 'nearby', selected: null, filters: { ...useStore.getState().filters, near: { lat: d.lat[i], lng: d.lng[i], km: 1, label: d.name[i] } } })
                    }
                  >
                    <LocateFixed size={13} /> Leads nearby
                  </button>
                )}
                <a className="btn sm" href={gmaps} target="_blank" rel="noreferrer">
                  <ExternalLink size={13} /> Google Maps
                </a>
              </div>
            </div>
          </details>

          <details className="more">
            <summary>Why this score? ({scores.score[i]}/100)</summary>
            <div className="why">
              {why.items
                .filter((x) => x.max > 0)
                .map((x) => (
                  <div className="why-row" key={x.key}>
                    <span>{x.label}</span>
                    <div className="why-track">
                      <div className="why-fill" style={{ width: `${(x.points / x.max) * 100}%` }} />
                    </div>
                    <span className="num muted" style={{ textAlign: 'right' }}>
                      +{x.points.toFixed(0)}
                    </span>
                  </div>
                ))}
              {why.penalties.map((p) => (
                <div className="why-row" key={p.label}>
                  <span style={{ color: 'var(--critical)' }}>{p.label}</span>
                  <span />
                  <span className="num" style={{ textAlign: 'right', color: 'var(--critical)' }}>
                    {p.points}
                  </span>
                </div>
              ))}
            </div>
          </details>

          {det && det.sources.length > 0 && (
            <details className="more">
              <summary>Where this data came from</summary>
              <div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                  {det.sources.map((s) => (
                    <li key={s.u} style={{ overflowWrap: 'anywhere' }}>
                      <span className="muted">{s.t.replace(/_/g, ' ')}: </span>
                      <a href={s.u} target="_blank" rel="noreferrer">
                        {s.u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70)}
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="tiny" style={{ marginBottom: 0 }}>
                  {det.origin}
                  {det.merged > 1 ? ` · combined from ${det.merged} records` : ''}
                  {det.scrapedAt ? ` · collected ${new Date(det.scrapedAt).toLocaleDateString()}` : ''}
                </p>
              </div>
            </details>
          )}
        </div>
      </aside>
    </>
  );
}

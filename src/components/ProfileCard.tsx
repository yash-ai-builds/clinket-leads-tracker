import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Copy, Hand, Undo2 } from 'lucide-react';
import type { LeadDetail } from '../lib/data';
import { ago, claimActive, CHECK, MISSING, profileDetails, READINESS, reviewDone, reviewNote, reviewOf, REVIEW_REASONS, setStage, setupInfo, takeReview, SKIP_REASONS, STAGE, stageOf, startNextProfile } from '../lib/setup';
import { useStore } from '../lib/store';
import ProfileBadge from './ProfileBadge';

/**
 * "Clinket profile" card in the lead drawer: one clear path.
 *   Not on Clinket → [Start adding] → copy details → paste Clinket ID → [Done, it's on Clinket]
 */
export default function ProfileCard({ i, det }: { i: number; det: LeadDetail | null }) {
  const d = useStore((s) => s.dataset)!;
  const id = d.id[i];
  const e = useStore((s) => s.pipeline[id]);
  const me = useStore((s) => s.me);
  const [ref, setRef] = useState(e?.c ?? '');
  useEffect(() => setRef(e?.c ?? ''), [e?.c, id]);

  const info = setupInfo(d);
  const ready = info.readiness[i];
  let k = stageOf(e);
  const claimed = claimActive(e);
  if (k === 'adding' && !claimed) k = 'none'; // abandoned start
  const mine = k === 'adding' && e?.kb === me;
  const name = d.name[i];
  const by = e?.kb ? ` by ${e.kb === me ? 'you' : e.kb}` : '';
  const when = e?.ku ? ` · ${ago(e.ku)}` : '';
  const cleanRef = () => ref.trim().toUpperCase();

  const start = () => setStage(id, 'adding', { toast: `You’re adding ${name}. Teammates will see it’s taken.` });
  const done = () => setStage(id, 'live', { c: cleanRef(), toast: `${name} is on Clinket.`, next: true });
  const unfinished = () => setStage(id, 'created', { c: cleanRef(), toast: `Saved: ${name} has an account, profile unfinished.` });

  return (
    <section className={`pcard-x pk-${k}`} style={{ borderColor: k === 'none' ? undefined : STAGE[k].color }}>
      <div className="pcx-h">
        <h4>Clinket profile</h4>
        <ProfileBadge id={id} />
      </div>

      {/* ---------------- not on Clinket yet */}
      {k === 'none' && (
        <>
          <p className="pcx-p">
            <span className={`rd rd-${ready}`}>{READINESS[ready].label}</span> {READINESS[ready].hint}.
          </p>
          {ready !== MISSING ? (
            <>
              <div className="pcx-acts">
                <button className="btn lime" onClick={start}>
                  <Hand size={15} /> Start adding this profile
                </button>
                <CantAdd id={id} name={name} />
              </div>
              <p className="tiny">Starting marks it as yours, so nobody else adds the same business.</p>
              {ready === CHECK && <Details i={i} det={det} collapsed />}
            </>
          ) : (
            <div className="pcx-acts">
              <CantAdd id={id} name={name} open />
            </div>
          )}
        </>
      )}

      {/* ---------------- someone else is on it */}
      {k === 'adding' && !mine && (
        <>
          <p className="pcx-p">
            <b>{e?.kb}</b> started this profile {ago(e?.ku ?? 0)}. To avoid adding it twice, leave it to them.
          </p>
          <div className="pcx-acts">
            <button className="btn sm" onClick={() => setStage(id, 'adding', { toast: `You took over ${name}.` })}>
              Take over
            </button>
          </div>
        </>
      )}

      {/* ---------------- I'm adding it: the three steps */}
      {mine && (
        <>
          <ol className="steps">
            <li>
              <div className="sh">Copy these details into Clinket’s business app</div>
              <Details i={i} det={det} />
            </li>
            <li>
              <div className="sh">Create the profile there, then paste its Clinket ID here</div>
              <input className="inp pcx-ref" value={ref} placeholder="Clinket ID (optional)" onChange={(ev) => setRef(ev.target.value)} />
            </li>
            <li>
              <div className="sh">Save it</div>
              <div className="pcx-acts">
                <button className="btn good" onClick={done}>
                  <Check size={15} /> Done, it’s on Clinket
                </button>
                <button className="btn sm" onClick={unfinished} title="The account exists, but services, prices or photos still need adding">
                  Account made, profile unfinished
                </button>
              </div>
            </li>
          </ol>
          <div className="pcx-foot">
            <button className="link-btn" onClick={() => setStage(id, '', { toast: `${name} moved to To add.` })}>
              Move back to To add
            </button>
            <CantAdd id={id} name={name} link />
          </div>
        </>
      )}

      {/* ---------------- account exists, profile needs work */}
      {k === 'created' && (
        <>
          <p className="pcx-p">
            Account made{by}
            {when}
            {e?.c ? (
              <>
                {' '}
                · ID <b className="num">{e.c}</b>
              </>
            ) : null}
            . Finish the profile (services, prices, hours, photos), then mark it done.
          </p>
          <div className="pcx-acts">
            <button className="btn good" onClick={() => setStage(id, 'live', { toast: `${name} is on Clinket.`, next: true })}>
              <Check size={15} /> Profile complete, it’s on Clinket
            </button>
            <UndoBtn id={id} name={name} />
          </div>
          <Details i={i} det={det} collapsed />
          <RefEdit id={id} />
        </>
      )}

      {/* ---------------- done */}
      {k === 'live' && (
        <>
          <p className="pcx-p">
            Added{by}
            {when}
            {e?.c ? (
              <>
                {' '}
                · ID <b className="num">{e.c}</b>
              </>
            ) : null}
            {e?.kn && !reviewOf(e) ? ` · ${e.kn}` : ''}.
          </p>
          <ReviewBox id={id} name={name} />
          <div className="pcx-acts">
            <button className="btn sm lime" onClick={() => startNextProfile(i)}>
              Start next profile <ArrowRight size={14} />
            </button>
            <UndoBtn id={id} name={name} />
          </div>
          {!e?.c && <RefEdit id={id} />}
        </>
      )}

      {/* ---------------- not adding */}
      {k === 'skip' && (
        <>
          <p className="pcx-p">
            Not adding{e?.kn ? `: ${e.kn}` : ''}
            {by && ` (${by.trim()}${when})`}.
          </p>
          <div className="pcx-acts">
            <UndoBtn id={id} name={name} />
          </div>
        </>
      )}
    </section>
  );
}

/** On Clinket, but Clinket's import held it for a person to check. */
function ReviewBox({ id, name }: { id: string; name: string }) {
  const e = useStore((s) => s.pipeline[id]);
  const me = useStore((s) => s.me);
  const r = reviewOf(e);
  if (!r) {
    const mark = () => {
      const why = prompt(`Why does ${name} need a review? (Clinket’s import says why under Reasons.)`, REVIEW_REASONS[0]);
      if (why == null) return;
      useStore.getState().updateLead(id, { kn: reviewNote(why || REVIEW_REASONS[2]) }, 'Needs review');
    };
    return (
      <button className="link-btn" style={{ fontSize: 12.5 }} onClick={mark} title="Clinket’s import held it for review">
        Clinket is holding it for review?
      </button>
    );
  }
  return (
    <div className="pcx-review">
      <b>Needs review</b>
      {r.why ? `: ${r.why}` : ''}. {r.who ? <>{r.who === me ? 'You are' : <b>{r.who} is</b>} checking it.</> : 'Nobody has taken it yet.'}
      <div className="pcx-acts" style={{ marginTop: 6 }}>
        {r.who !== me && (
          <button className="btn sm" onClick={() => takeReview(id)}>
            Take review
          </button>
        )}
        <button className="btn sm good" onClick={() => reviewDone(id, name)} title="Checked and fixed in Clinket">
          <Check size={13} /> Review done
        </button>
      </div>
    </div>
  );
}

function UndoBtn({ id, name }: { id: string; name: string }) {
  return (
    <button className="btn sm ghost-btn" onClick={() => setStage(id, '', { toast: `${name} moved to To add.` })} title="Not on Clinket after all">
      <Undo2 size={13} /> Move back to To add
    </button>
  );
}

function RefEdit({ id }: { id: string }) {
  const e = useStore((s) => s.pipeline[id]);
  const updateLead = useStore((s) => s.updateLead);
  const [v, setV] = useState(e?.c ?? '');
  useEffect(() => setV(e?.c ?? ''), [e?.c]);
  const save = () => {
    const x = v.trim().toUpperCase();
    if (x !== (e?.c ?? '')) updateLead(id, { c: x });
  };
  return (
    <label className="pcx-refrow">
      Clinket ID
      <input className="inp pcx-ref" value={v} placeholder="Paste it here" onChange={(ev) => setV(ev.target.value)} onBlur={save} onKeyDown={(ev) => ev.key === 'Enter' && save()} />
    </label>
  );
}

/** "Can't add" menu: already on Clinket, or a reason to skip. */
function CantAdd({ id, name, open, link }: { id: string; name: string; open?: boolean; link?: boolean }) {
  const [show, setShow] = useState(!!open);
  const [other, setOther] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!show || open) return;
    const close = (ev: MouseEvent) => !box.current?.contains(ev.target as Node) && setShow(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [show, open]);
  const skip = (why: string) => {
    setStage(id, 'skip', { kn: why, toast: `${name}: not adding (${why}).` });
    setShow(false);
  };
  const menu = (
    <div className={open ? 'cant-inline' : 'cant-menu'}>
      <button onClick={() => (setStage(id, 'live', { kn: 'Was already on Clinket', toast: `${name} marked as already on Clinket.` }), setShow(false))}>
        <b>It’s already on Clinket</b>
      </button>
      {SKIP_REASONS.map((r) => (
        <button key={r} onClick={() => skip(r)}>
          {r}
        </button>
      ))}
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          if (other.trim()) skip(other.trim());
        }}
      >
        <input className="inp" placeholder="Other reason…" value={other} onChange={(ev) => setOther(ev.target.value)} />
      </form>
    </div>
  );
  if (open)
    return (
      <div style={{ width: '100%' }}>
        <div className="tiny" style={{ marginBottom: 6 }}>
          Nothing to make a login with. If you know more:
        </div>
        {menu}
      </div>
    );
  return (
    <div className="cant" ref={box}>
      <button className={link ? 'link-btn' : 'btn sm'} onClick={() => setShow(!show)}>
        Can’t add it <ChevronDown size={13} />
      </button>
      {show && menu}
    </div>
  );
}

/** The details to type into Clinket, each with a copy button. */
function Details({ i, det, collapsed }: { i: number; det: LeadDetail | null; collapsed?: boolean }) {
  const d = useStore((s) => s.dataset)!;
  const [copied, setCopied] = useState<string | null>(null);
  const [open, setOpen] = useState(!collapsed);
  const info = setupInfo(d);
  const f = profileDetails(d, i, det);
  const copy = (text: string, label: string) =>
    navigator.clipboard.writeText(text).then(() => {
      setCopied(label);
      setTimeout(() => setCopied(null), 1200);
    });
  const rows: [string, string][] = [
    ['Business', f.business],
    ['Email', f.email],
    ['Phone', f.phone],
    ['Dialling code', f.dial],
    ['Country', f.country],
    ['First name', f.first],
    ['Last name', f.last],
    ['Website', d.website[i] ? (/^https?:/i.test(d.website[i]) ? d.website[i] : 'https://' + d.website[i]) : ''],
    ['Logo', d.logo.get(i) ?? ''],
  ];
  const all = rows.filter(([, v]) => v).map(([l, v]) => `${l}: ${v}`).join('\n');
  const warn: string[] = [];
  if (!f.email) warn.push('No email in our data.');
  else if (!info.uniqueEmail[i]) warn.push('This email is also listed for another business: make sure it’s theirs.');
  if (!f.phone) warn.push('No phone number in our data.');
  else if (!info.uniqueMobile[i]) warn.push(d.meta.country === 'CA' ? 'We can’t tell if this number takes texts. It may be a landline.' : 'This looks like a landline, or it’s shared with other businesses.');
  if (!f.first) warn.push('No owner name in our data: use the name the business goes by.');

  if (!open)
    return (
      <button className="link-btn" style={{ marginTop: 8 }} onClick={() => setOpen(true)}>
        Show the details to copy
      </button>
    );
  return (
    <div className="pdet">
      <div className="pform">
        {rows.map(([label, v]) => (
          <div key={label} className="pf">
            <span className="l">{label}</span>
            <span className={`v ${v ? '' : 'none'}`}>
              {v && (label === 'Website' || label === 'Logo') ? (
                <a href={v} target="_blank" rel="noopener noreferrer" title={label === 'Logo' ? 'Open the image (right-click → Save image)' : 'Open their website'}>
                  {label === 'Logo' ? 'Open logo image' : v.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}
                </a>
              ) : (
                v || 'not in our data'
              )}
            </span>
            {v ? (
              <button className="ghost" title={`Copy ${label.toLowerCase()}`} onClick={() => copy(v, label)}>
                {copied === label ? <Check size={13} color="var(--good)" /> : <Copy size={13} />}
              </button>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
      <div className="pdet-foot">
        <button className="btn sm" onClick={() => copy(all, 'all')}>
          {copied === 'all' ? <Check size={13} /> : <Copy size={13} />} {copied === 'all' ? 'Copied' : 'Copy all'}
        </button>
      </div>
      {warn.length > 0 && (
        <ul className="pwarn">
          {warn.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Undo2 } from 'lucide-react';
import type { LeadDetail } from '../lib/data';
import { ADMIN_URL, CHECK, MISSING, providerForm, READINESS_LABEL, SETUP_LABEL, SETUP_STAGES, setupIndex, setupInfo } from '../lib/setup';
import { useStore } from '../lib/store';

/** Clinket setup for one lead: the "Add a provider" values, ready to copy, and the stage. */
export default function SetupSection({ i, det }: { i: number; det: LeadDetail | null }) {
  const d = useStore((s) => s.dataset)!;
  const e = useStore((s) => s.pipeline[d.id[i]]);
  const updateLead = useStore((s) => s.updateLead);
  const [copied, setCopied] = useState<string | null>(null);
  const [ref, setRef] = useState(e?.c ?? '');
  useEffect(() => setRef(e?.c ?? ''), [e?.c, i]);

  const id = d.id[i];
  const info = setupInfo(d);
  const ready = info.readiness[i];
  const f = providerForm(d, i, det);
  const k = e?.k;
  const at = setupIndex(k);

  const copy = (text: string, label: string) =>
    navigator.clipboard.writeText(text).then(() => {
      setCopied(label);
      setTimeout(() => setCopied(null), 1200);
    });

  const warn: string[] = [];
  if (!f.email) warn.push('No email in our data.');
  else if (!info.uniqueEmail[i]) warn.push('This email is also listed for another business: check it is theirs.');
  if (!f.phone) warn.push('No phone number in our data.');
  else if (!info.uniqueMobile[i]) warn.push(d.meta.country === 'CA' ? 'We can’t tell if this number takes texts. It may be a landline.' : 'This number looks like a landline or is shared with other businesses.');
  if (!f.first) warn.push('No owner name in our data: use the name the business goes by.');

  const rows: [string, string][] = [
    ['Email', f.email],
    ['Phone number', f.phone],
    ['First name', f.first],
    ['Last name', f.last],
    ['Dialling code', f.dial],
    ['Country', f.country],
    ['Which experience', f.experience],
  ];

  const saveRef = () => {
    const v = ref.trim().toUpperCase();
    if (v !== (e?.c ?? '')) updateLead(id, { c: v, ...(v && !k ? { k: 'created' as const } : {}) });
  };

  return (
    <section className="sec setup-sec">
      <h4>
        Clinket setup
        {k ? (
          <span className="rd" style={{ background: 'var(--lime-soft)' }}>{SETUP_LABEL[k]}</span>
        ) : (
          <span className={`rd rd-${ready}`}>{READINESS_LABEL[ready]}</span>
        )}
      </h4>

      {k === 'skip' ? (
        <div className="note">
          Skipped{e?.kb ? ` by ${e.kb}` : ''}
          {e?.kn ? `: ${e.kn}` : '.'}{' '}
          <button className="link-btn" onClick={() => updateLead(id, { k: '', kn: '' })}>
            <Undo2 size={12} /> Undo
          </button>
        </div>
      ) : (
        <>
          <div className="stepper setup-steps">
            {SETUP_STAGES.map((s, n) => (
              <button key={s.id} className={`st ${n <= at ? 'done' : ''}`} title={s.hint} onClick={() => updateLead(id, { k: n === at ? (n ? SETUP_STAGES[n - 1].id : '') : s.id })}>
                <div className="bar" />
                {n <= at && <Check size={11} />} {s.label}
              </button>
            ))}
          </div>
          <div className="tiny" style={{ marginTop: 6 }}>
            {k
              ? `${SETUP_LABEL[k]}${e?.kb ? ` by ${e.kb}` : ''}${e?.ku ? ` · ${new Date(e.ku).toLocaleDateString()}` : ''}. Click a step to change it.`
              : ready === MISSING
                ? 'We have no email or phone for this business, so there is nothing to sign in with yet.'
                : 'Add them in the admin suite with these details, then click “Account created”. No need to contact them first.'}
          </div>
        </>
      )}

      {ready !== MISSING && k !== 'skip' && (
        <>
          <div className="pform">
            {rows.map(([label, v]) => (
              <div key={label} className="pf">
                <span className="l">{label}</span>
                <span className={`v ${v ? '' : 'none'}`}>{v || 'not in our data'}</span>
                {v ? (
                  <button className="ghost" title={`Copy ${label.toLowerCase()}`} onClick={() => copy(v, label)}>
                    {copied === label ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
          {(ready === CHECK || warn.length > 0) && (
            <ul className="pwarn">
              {warn.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
        </>
      )}

      <div className="setup-row">
        <label>
          Clinket ID
          <input className="inp" value={ref} placeholder="e.g. YWXOHP" onChange={(ev) => setRef(ev.target.value)} onBlur={saveRef} onKeyDown={(ev) => ev.key === 'Enter' && saveRef()} />
        </label>
        <a className="btn sm" href={ADMIN_URL} target="_blank" rel="noreferrer">
          <ExternalLink size={13} /> Admin suite
        </a>
        {k !== 'skip' && (
          <button
            className="btn sm"
            title="Not a fit for Clinket, closed, or details are wrong"
            onClick={() => {
              const why = prompt('Why skip this business? (e.g. closed, not a fit, wrong details)');
              if (why != null) updateLead(id, { k: 'skip', kn: why.trim() }, why.trim() || undefined);
            }}
          >
            Skip
          </button>
        )}
      </div>
    </section>
  );
}

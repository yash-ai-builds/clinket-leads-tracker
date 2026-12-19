import { useState, type ReactNode } from 'react';
import { ArrowRight, MessageCircle, Phone, Mail, Sparkles } from 'lucide-react';
import { TIER_COLOR, TIER_HINT, TIER_LABEL, TIERS } from '../lib/scoring';
import { useStore } from '../lib/store';
import ClinketMark from './ClinketMark';

type Slide = { art: ReactNode; title: string; body: ReactNode };

export default function Guide() {
  const set = useStore((s) => s.set);
  const manifest = useStore((s) => s.manifest);
  const total = manifest.reduce((a, m) => a + m.records, 0);
  const [i, setI] = useState(0);
  const close = () => set({ guideOpen: false, view: 'setup' });

  const slides: Slide[] = [
    {
      art: <Sparkles size={56} strokeWidth={1.5} />,
      title: 'Welcome 👋',
      body: (
        <p>
          We've collected <b>{total.toLocaleString()}</b> local service businesses in Ontario and India. This tool shows you which ones to contact first and keeps track of
          every conversation, so we can get the best providers onto Clinket.
        </p>
      ),
    },
    {
      art: (
        <div style={{ display: 'flex', gap: 10 }}>
          {TIERS.map((t, k) => (
            <span key={t} className="tier-pill" style={{ background: TIER_COLOR[t], height: 44, minWidth: 54, fontSize: 18 }}>
              {[85, 52, 41, 20][k]}
            </span>
          ))}
        </div>
      ),
      title: 'Every lead has a score',
      body: (
        <>
          <p>The score (0–100) says how good a lead is: can we reach them, is their profile complete, and do they fit what we're focusing on. Darker = better.</p>
          <div className="legend" style={{ fontSize: 13 }}>
            {TIERS.map((t) => (
              <span key={t}>
                <i style={{ background: TIER_COLOR[t] }} />
                <b>{TIER_LABEL[t]}</b>&nbsp;{TIER_HINT[t].toLowerCase()}
              </span>
            ))}
          </div>
        </>
      ),
    },
    {
      art: (
        <div style={{ display: 'flex', gap: 14 }}>
          <Phone size={44} strokeWidth={1.5} />
          <MessageCircle size={44} strokeWidth={1.5} />
          <Mail size={44} strokeWidth={1.5} />
        </div>
      ),
      title: 'Contact, then tap what happened',
      body: (
        <p>
          Open any lead to call, WhatsApp or email them in one click, with an intro message ready to go. Afterwards tap the result, like <b>No answer</b>,{' '}
          <b>Interested</b> or <b>Signed up</b>. Follow-up reminders are set for you.
        </p>
      ),
    },
    {
      art: <ClinketMark size={64} color="#97ef29" />,
      title: 'Start on “Profiles”',
      body: (
        <p>
          <b>Profiles</b> is where we put businesses on Clinket: pick a city and a category, press <b>Take these 25</b> and work through your list. Businesses already on Clinket carry the green Clinket mark everywhere. <b>Today</b> shows your outreach list, your week, and the leads closest to your area. <b>Nearby</b> finds the closest leads to any place, with distances. <b>Map</b>,{' '}
          <b>Pipeline</b> and <b>Insights</b> give the bigger picture.
        </p>
      ),
    },
  ];
  const s = slides[i];
  const last = i === slides.length - 1;

  return (
    <div className="modal-back" onClick={close}>
      <div className="modal guide" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="How it works">
        <div className="guide-b">
          <div className="guide-art">{s.art}</div>
          <h2>{s.title}</h2>
          {s.body}
        </div>
        <div className="guide-f">
          <div className="dots">
            {slides.map((_, k) => (
              <i key={k} className={k === i ? 'on' : ''} />
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {i > 0 ? (
              <button className="btn" onClick={() => setI(i - 1)}>
                Back
              </button>
            ) : (
              <button className="btn" onClick={close}>
                Skip
              </button>
            )}
            <button className="btn primary" onClick={() => (last ? close() : setI(i + 1))}>
              {last ? "Let's go" : 'Next'} <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

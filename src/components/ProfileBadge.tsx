import { Ban, Hourglass, PencilLine } from 'lucide-react';
import { claimActive, reviewOf, STAGE, stageOf, type Stage } from '../lib/setup';
import { useStore, type PipelineEntry } from '../lib/store';
import ClinketMark from './ClinketMark';

/** The icon for a Clinket profile stage. Same icon and colour everywhere a business shows up. */
export function StageIcon({ k, size = 14 }: { k: Stage; size?: number }) {
  const c = STAGE[k].color;
  switch (k) {
    case 'live':
      return <ClinketMark size={size} color={c} />;
    case 'adding':
      return <Hourglass size={size} color={c} strokeWidth={2.4} />;
    case 'created':
      return <PencilLine size={size} color={c} strokeWidth={2.4} />;
    case 'skip':
      return <Ban size={size} color={c} strokeWidth={2.2} />;
    default:
      return <ClinketMark size={size} color="#c9cdd2" />;
  }
}

function label(k: Stage, e: PipelineEntry | undefined, me: string) {
  if (k === 'adding') {
    if (!claimActive(e)) return 'Not on Clinket (start abandoned)';
    return e?.kb === me ? 'You’re adding this' : `${e?.kb ?? 'Someone'} is adding`;
  }
  const r = reviewOf(e);
  if (r) return `On Clinket, needs review${r.who ? ` (${r.who === me ? 'you' : r.who})` : ''}`;
  return STAGE[k].label;
}

/**
 * Clinket profile badge.
 * - `pill`: icon + words (tables, drawer, profile lists)
 * - `icon`: icon only, with a tooltip (dense lists, cards)
 * `hideNone` hides the badge for businesses that aren't on Clinket; `quietNone` shows just the grey icon for them.
 */
export default function ProfileBadge({ id, mode = 'pill', hideNone = false, quietNone = false }: { id: string; mode?: 'pill' | 'icon'; hideNone?: boolean; quietNone?: boolean }) {
  const e = useStore((s) => s.pipeline[id]);
  const me = useStore((s) => s.me);
  let k = stageOf(e);
  if (k === 'adding' && !claimActive(e)) k = 'none';
  if (hideNone && k === 'none') return null;
  const text = label(k, e, me);
  const tip = `Clinket profile: ${text}${e?.c ? ` · ID ${e.c}` : ''}${(k === 'skip' || reviewOf(e)) && e?.kn ? ` · ${reviewOf(e)?.why || e.kn}` : ''}`;
  if (mode === 'icon' || (quietNone && k === 'none'))
    return (
      <span className={`pb-icon pb-${k}`} title={tip} aria-label={tip}>
        <StageIcon k={k} size={13} />
      </span>
    );
  return (
    <span className={`pbadge pb-${k}`} title={tip} style={{ background: STAGE[k].soft, color: k === 'none' ? 'var(--text-3)' : STAGE[k].color }}>
      <StageIcon k={k} size={13} />
      {text}
    </span>
  );
}

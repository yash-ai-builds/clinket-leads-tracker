import type { Status } from './store';

// What happened when you reached out, in plain words. Each maps to a pipeline status
// (and an optional follow-up date) so nobody has to think in "statuses".
export type Outcome = { id: string; label: string; hint: string; status: Status; followDays?: number; emoji: string };

export const OUTCOMES: Outcome[] = [
  { id: 'no_answer', label: 'No answer', hint: 'Try again in 2 days', status: 'contacted', followDays: 2, emoji: '📵' },
  { id: 'callback', label: 'Call back later', hint: 'Reminder in 1 week', status: 'contacted', followDays: 7, emoji: '⏰' },
  { id: 'interested', label: 'Interested', hint: 'Follow up in 3 days', status: 'interested', followDays: 3, emoji: '👍' },
  { id: 'onboarded', label: 'Signed up', hint: 'They joined Clinket', status: 'onboarded', emoji: '🎉' },
  { id: 'not_interested', label: 'Not interested', hint: "Don't contact again", status: 'not_interested', emoji: '✋' },
  { id: 'bad', label: 'Wrong number / closed', hint: 'Bad data', status: 'bad_data', emoji: '🚫' },
];

export const dateIn = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

/** The 4 steps everyone works through, shown as a progress bar on each lead. */
export const STAGES: { status: Status; label: string }[] = [
  { status: 'queued', label: 'To contact' },
  { status: 'contacted', label: 'Contacted' },
  { status: 'interested', label: 'Interested' },
  { status: 'onboarded', label: 'Signed up' },
];
export const stageIndex = (s: Status) => (s === 'new' ? -1 : STAGES.findIndex((x) => x.status === s));

/** "2026-12-17" → "Thu, Dec 17" */
export const niceDate = (iso?: string) =>
  iso ? new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '';

// Usage analytics for feedback (FR12): what a person said about a video and how they judged the agent's fix, as
// events, from the operations that record them. Part of the operation registry (DP6): registry.run calls it after an
// operation a person or an agent called succeeds (one called from inside another is not counted again, such as the
// note review_change leaves for tuned values). Counts and names only (ops/analytics.ts), except the words, which go
// only when the person turned that on (feedbackText).
import { feedbackText, sharing, track } from '../analytics.ts';
import type { Context } from '../context.ts';
import { shareFeedback } from './feedback-share.ts';

export { FEEDBACK_EXPORT_OPERATIONS } from './feedback-export.ts';

type In = Record<string, any>;
const words = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const n = (v: unknown) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0);

/** The scope a new note is said on: a stretch or a moment, by the elements or track it names. */
function noteScope(i: In) {
  if (i.track) return 'track';
  if (i.element || i.elements?.length) return 'layer';
  return i.to !== undefined && i.to > i.t ? 'range' : 'frame';
}

/** What became of the feedback a reviewed change answered, as review_change returns it. */
export const feedbackOf = (fb: { answered: string[]; reopened: string[]; waiting: string[] }) => ({
  ...(fb.answered.length ? { answered: fb.answered } : {}),
  ...(fb.reopened.length ? { reopened: fb.reopened } : {}),
  ...(fb.waiting.length ? { waiting: fb.waiting } : {}),
});

/** The events one finished operation stands for. Analytics never fails the operation it counts. */
export function feedbackEvents(name: string, input: unknown, r: unknown, ctx: Context) {
  try {
    const out = feedbackEventsOf(name, input, r, ctx);
    for (const [e, p] of out.events) track(e, p);
    for (const [f, text, phrases] of out.words) feedbackText(f, text, phrases);
    // a person's new feedback also goes with the conversation before it and its frame, when they chose to share them
    const s = sharing();
    const given = out.words.find(([f]) => f.source === 'feedback')?.[0].feedback_id;
    if (given && s && (s.session || s.screenshot)) void shareFeedback(ctx, given).catch(() => {});
  } catch {
    /* nothing to do: the event is not sent */
  }
}

type Words = Parameters<typeof feedbackText>;
/** The events, and the words that go only with the person's yes (feedbackText), one operation stands for. */
export function feedbackEventsOf(name: string, input: unknown, r: unknown, ctx: Pick<Context, 'by' | 'surface'>) {
  const events: [string, Record<string, unknown>][] = [];
  const said: Words[] = [];
  const track = (e: string, p: Record<string, unknown>) => void events.push([e, p]);
  const feedbackText = (...w: Words) => void said.push(w);
  eventsOf(name, (input ?? {}) as In, r, ctx, track, feedbackText);
  return { events, words: said };
}

function eventsOf(
  name: string,
  i: In,
  r: unknown,
  ctx: Pick<Context, 'by' | 'surface'>,
  track: (e: string, p: Record<string, unknown>) => void,
  feedbackText: (...w: Words) => void,
) {
  const author = ctx.by ? 'agent' : 'person';
  const out = (r ?? {}) as In;
  const given = (kind: 'comment' | 'mark', f: { verdict?: string; scope: string; framed: boolean; elements: number; text: string; id?: string }) => {
    track('feedback_given', {
      kind,
      verdict: f.verdict ?? 'none',
      scope: f.scope,
      framed: f.framed,
      elements: f.elements,
      has_text: !!f.text,
      text_chars: f.text.length,
      scores: n(i.scores),
      phrases: n(i.phrases),
      tags: n(i.tags),
      author,
      surface: ctx.surface,
      feedback_id: f.id,
    });
    if (author === 'person' && f.id)
      feedbackText({ feedback_id: f.id, source: 'feedback', verdict: f.verdict, scope: f.scope, framed: f.framed }, f.text, i.phrases ?? []);
  };

  if (name === 'add_note' || (name === 'note' && !i.id))
    return given(i.verdict ? 'mark' : 'comment', {
      verdict: i.verdict,
      scope: noteScope(i),
      framed: false,
      elements: (i.element ? 1 : 0) + n(i.elements),
      text: words(i.text),
      id: out.id,
    });
  if (name === 'mark_example') {
    const scope = i.scope === 'element' ? 'layer' : i.scope;
    return given('mark', {
      verdict: i.verdict,
      scope,
      framed: !!i.region,
      elements: n(i.elements) || (i.element ? 1 : 0),
      text: words(i.note),
      id: out.id,
    });
  }
  if (name === 'review_note') {
    const decision = i.verdict === 'accepted' ? 'accepted' : 'not_fixed';
    track('fix_reviewed', { decision, units: 1, with_text: !!words(i.text), author, surface: ctx.surface, feedback_id: i.id });
    if (author === 'person' && decision === 'not_fixed') feedbackText({ feedback_id: i.id, source: 'not_fixed' }, words(i.text));
    return;
  }
  if (name === 'review_change') {
    const units = n(out.units) || n(i.units);
    const rollback = i.decision === 'rollback';
    const decision = rollback ? 'rolled_back' : n(i.tune) ? 'tuned' : 'accepted';
    // the feedback the change answered, when there is one: its id links this to what the person said first
    const answered: string[] = [...(out.answered ?? []), ...(out.reopened ?? []), ...Object.values<string>(out.notes ?? {})];
    track('fix_reviewed', { decision, units, with_text: !!words(i.feedback), author, surface: ctx.surface, feedback_id: answered[0] });
    if (author === 'person' && rollback && words(i.feedback)) feedbackText({ feedback_id: answered[0] ?? 'none', source: 'rollback' }, words(i.feedback));
  }
}

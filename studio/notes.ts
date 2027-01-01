// Comments as the Studio writes and answers them, on whatever the tab in front shows: its composition, or the library
// item it is on (noteOn: an asset, a reference video, a picture or sound, a rule, skill or code file). Split from store.ts.
import type { InPage } from '../core/page-parts.ts';
import { rpc, type Region } from './api';
import { extras, noteAt, noteComposition, noteOn, refer, refresh, type Rating } from './store';
import { here } from './scope';

/** A comment on a moment, or on a stretch from t to `to`, optionally about one layer. */
export async function addNote(
  at: {
    t: number;
    to?: number;
    scene?: string;
    layer?: string;
    /** Nodes of `layer`'s graph it is about too (their ids in the layer), picked together in the graph. */
    nodes?: string[];
    layers?: string[];
    track?: string;
    region?: Region;
    /** What the pages under the region draw there (core/page-parts.ts). */
    inPage?: InPage[];
    untimed?: boolean;
    /** Keyframes it is about (their element, value and time from the element's start). */
    keys?: { element: string; value: string; t: number }[];
  },
  text: string,
  rating: Rating = {},
) {
  const [w, on, item] = [here(), noteComposition(), noteOn()];
  // on anything else the tab shows, the item itself: its own seconds (none for what has no time) and pixels, no elements
  const n = await rpc(
    'add_note',
    on
      ? {
          composition: on,
          t: +at.t.toFixed(3),
          ...(at.to !== undefined ? { to: +at.to.toFixed(3) } : {}),
          ...(at.layer ? { element: at.layer } : {}),
          ...(at.layer && at.nodes?.length ? { nodes: at.nodes } : {}),
          ...(at.layers?.length ? { elements: at.layers } : {}),
          ...(at.track ? { track: at.track } : {}),
          ...(at.region ? { region: at.region } : {}),
          ...(at.inPage?.length ? { inPage: at.inPage } : {}),
          ...(at.keys?.length ? { keys: at.keys } : {}),
          // the frame as the person sees it now, kept with what they wrote
          frame: true,
          text,
          ...extras(rating),
        }
      : {
          on: item,
          ...(at.untimed ? {} : { t: +at.t.toFixed(3) }),
          ...(!at.untimed && at.to !== undefined ? { to: +at.to.toFixed(3) } : {}),
          ...(at.region ? { region: at.region } : {}),
          text,
          ...extras(rating),
        },
    w,
  );
  await w.run(refresh);
  if (rating.quote !== false) w.run(() => refer(on ? { kind: 'note', composition: on, id: n.id } : { kind: 'note', composition: '', on: item, id: n.id }));
  return n;
}
// An empty item still goes through the registry's missing-target error when the tab has no feedback.
const threadTarget = () => noteAt() ?? { on: '' };

/** A person marks feedback (a note or a good / bad mark) handled, or open again. */
export async function settleNote(id: string, status: 'open' | 'resolved', reason?: 'resolved' | 'not_planned') {
  const w = here();
  await rpc('set_note_status', { ...threadTarget(), id, status, ...(reason ? { reason } : {}) }, w);
  await w.run(refresh);
}
export async function tagNote(id: string, tag: string, remove = false) {
  const w = here();
  await rpc('tag_note', { ...threadTarget(), id, tag, remove }, w);
  await w.run(refresh);
}
/** The person opened feedback about an element made again (docs/decisions/feedback.md §6): its rebuilt mark goes. */
export async function seenRebuilt(id: string) {
  const w = here();
  await rpc('seen_rebuilt', { ...threadTarget(), id }, w);
  await w.run(refresh);
}
/** The person's verdict on a fix: accepted keeps what it changed; not_fixed opens the note again with what is still wrong. */
export async function reviewNote(id: string, verdict: 'accepted' | 'not_fixed', text = '', mentions: string[] = []) {
  const w = here();
  await rpc('review_note', { ...threadTarget(), id, verdict, ...(text.trim() ? { text: text.trim() } : {}), ...(mentions.length ? { mentions } : {}) }, w);
  await w.run(refresh);
}
export async function replyNote(id: string, text: string, mentions: string[] = []) {
  if (!text.trim()) return;
  const w = here();
  await rpc('reply_note', { ...threadTarget(), id, text: text.trim(), ...(mentions.length ? { mentions } : {}) }, w);
  await w.run(refresh);
}
